// home-project.test.mjs: the home resolves a project only from its own project list.
// Run: node --test scripts/lib/home-project.test.mjs
//
// The home's board tools read and move for a project only when the home's own `.agents/home-projects.json`
// holds one unique entry for it whose clone's origin is that entry's repository; a home coordinator starts
// for it only when that entry is also marked `"coordinated": true`. Every expectation below is written by hand from the list format
// in the shared-files skill, the home marker rule of the verify-green hook and the job-under-a-home
// contract, on real folders and a real clone; only GitHub's answer to the owner's account type is faked and, in the
// one-lookup tests, some clones' origins, failed runtimes reads, Git answers and reads of the list.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fileSystem, { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coordinatedHomeProjects, homeProject, localHomeProject, projectsFromListBytes } from './home-project.mjs';
// The launch rule's and the one lookup's exports are read through the module, so a build without them fails inside its test, not at load.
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
    const runtimesOf = () => ['claude'];
    assert.equal(homeProjectModule.homeProjectUse({ home: withField, find: { position: sibling, runtimesOf } }).use, 'usable', `${row}: the valid sibling's clone is enrolled`);
    assert.equal(homeProjectModule.homeProjectUse({ home: without, find: { position: siblingWithout, runtimesOf } }).use, 'usable', 'as for the list without the field');
  }
});

// new behaviour: `enrollingHome(folder, homes)` answers usable with the one home among the candidates whose list marks
// `folder` as an enrolled (coordinated) project, refused with the first home that lists it uncoordinated where none marks it,
// and unlisted where none lists it; two claims are an error, and a home whose list cannot be read is an error only for a
// folder under its own projects/.
const enrollingHome = (/** @type {string} */ folder, /** @type {string[]} */ homes) => {
  const exported = /** @type {Record<string, unknown>} */ (homeProjectModule).enrollingHome;
  assert.equal(typeof exported, 'function', 'home-project.mjs exports enrollingHome');
  return /** @type {(folder: string, homes: string[]) => unknown} */ (exported)(folder, homes);
};

const listOf = (/** @type {string} */ root) => join(root, '.agents', 'home-projects.json');

/** @typedef {{ use?: string, home?: string, cause?: string, entry?: { repositoryId?: string }, repositoryId?: string, [field: string]: unknown }} ProjectAnswer */

// The sentence of a refusal whose contract fixes its words and not whether the list's path stands before them.
const withoutListPath = (/** @type {ProjectAnswer} */ answer) => {
  const prefix = `${listOf(String(answer.home))}: `;
  return answer.cause?.startsWith(prefix) ? { ...answer, cause: answer.cause.slice(prefix.length) } : answer;
};

// A refusal the function made, not a failed check of the test or a crash of its own.
const refusal = (error) => error instanceof Error && error.name === 'Error';

test('home project home data: enrollingHome names the one home that lists the folder as enrolled, refused, or unlisted', () => {
  const claiming = home({ projects: [entry(), idleEntry] });
  const bystander = home({ projects: [idleEntry, entry({ name: 'uncoordinated', coordinated: false })] });
  const refused = /** @type {ProjectAnswer} */ (enrollingHome(enrolledClone, [bystander, home({ projects: [] }, { agents: 'absent' })]));
  assert.deepEqual({
    'a folder one home marks coordinated': enrollingHome(enrolledAlias, [bystander, claiming]),
    'a folder no list marks coordinated': refused && withoutListPath(refused),
    'a folder the list does not hold': enrollingHome(otherOriginClone, [claiming]),
  }, {
    'a folder one home marks coordinated': { use: 'usable', home: claiming, entry: entry() },
    'a folder no list marks coordinated': { use: 'refused', home: bystander, cause: 'project "uncoordinated" is not marked "coordinated": true' },
    'a folder the list does not hold': { use: 'unlisted' },
  });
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
  assert.deepEqual(enrollingHome(enrolledClone, [broken, claiming]), { use: 'usable', home: claiming, entry: entry() }, 'a folder elsewhere ignores the broken home');
  const listless = home(null, { agents: 'absent' });
  assert.deepEqual(enrollingHome(join(listless, 'projects', 'anything'), [listless]), { use: 'unlisted' }, 'a home that keeps no list lists nothing');
});

const lookup = /** @type {{ homeProjectUse: (question: { home: string, find: Record<string, unknown> }) => ProjectAnswer,
  homeProjectUses: (home: string) => ProjectAnswer[] | null, admittedOrOrdinary: (use: ProjectAnswer) => unknown }} */ (
  /** @type {unknown} */ (homeProjectModule));
const assertLookupExported = () => assert.equal(typeof lookup.homeProjectUse, 'function', 'home-project.mjs exports homeProjectUse');
const use = (/** @type {string} */ root, /** @type {Record<string, unknown>} */ find) => lookup.homeProjectUse({ home: root, find });

// Each row's answer, or the message it threw, so one comparison shows every row.
const answersOf = (/** @type {Record<string, () => unknown>} */ rows) => Object.fromEntries(Object.entries(rows).map(([row, ask]) => {
  try {
    return [row, ask()];
  } catch (error) {
    return [row, { threw: /** @type {Error} */ (error).message }];
  }
}));

// An answer whose contract asks for a cause and fixes none of its words.
const ANY_TEXT = 'any text';
const anyCause = (/** @type {ProjectAnswer} */ answer) => (typeof answer.cause === 'string' && answer.cause !== '' ? { ...answer, cause: ANY_TEXT } : answer);

const originOf = (/** @type {string} */ repository) => `https://github.com/${repository}.git`;
const fakeOrigin = (/** @type {string} */ repository) => () => `${originOf(repository)}\n`;
const claudeOnly = () => ['claude'];

// What `ask` answers and how often it read the list of the home at `root`, whose read number `read`, from 0, gives `textOf(read, text)`
// for the real text. Resyncing the builtin's named exports makes the module's own `readFileSync` import see the change.
function withListReads(t, root, ask, textOf = (/** @type {number} */ _read, /** @type {unknown} */ text) => text) {
  const readFile = fileSystem.readFileSync;
  let reads = 0;
  const reading = t.mock.method(fileSystem, 'readFileSync', (file, options) => {
    const text = readFile(file, options);
    return String(file) === listOf(root) ? textOf(reads++, text) : text;
  });
  syncBuiltinESMExports();
  try {
    return { ...ask(), reads };
  } finally {
    reading.mock.restore();
    syncBuiltinESMExports();
  }
}

// new behaviour: card #821. Oracle for this test and the four after it: the card's three answers, and the causes the home's
// helpers and the git guard gave before the lookup, written out.
test('ANTI-REGRESSION: home project use: one lookup gives each way of finding a project its usable, refused or unlisted answer', (t) => {
  assertLookupExported();
  const root = join(base, 'use-home');
  const enrolled = entry({ path: clone('enrolled', 'enrolled-owner/enrolled-repo', root), repositoryId: 'R_enrolled' });
  const uncoordinated = { ...idleEntry, path: join(root, 'projects', 'idle'), repositoryId: 'R_idle' };
  mkdirSync(uncoordinated.path);
  // Coordinated, but its clone is not the home's projects/moved.
  const moved = entry({ name: 'moved', path: join(base, 'use-home-moved'), repositoryId: 'R_moved' });
  home({ projects: [enrolled, uncoordinated, moved] }, { root });
  const listless = home(null, { agents: 'absent' });
  // Lists the uncoordinated entry alone, so a second read of the list can only be one that tries it.
  const loneRoot = join(base, 'lone-home');
  home({ projects: [{ ...uncoordinated, path: join(loneRoot, 'projects', 'idle') }] }, { root: loneRoot });

  const otherOwner = home({ projects: [entry({ repository: 'other-owner/enrolled-repo' })] });
  const aliased = entry({ path: enrolledAlias });
  const startupHome = home({ projects: [aliased, idleEntry] });
  const callbackError = new Error('the callback failed');
  const placed = entry({ name: 'placed', path: 'projects/placed' });
  const listHome = home({ projects: [placed] });
  mkdirSync(join(listless, 'projects', 'placed'), { recursive: true });

  const rewrittenRoot = join(base, 'rewritten-home');
  const rewritten = entry({ path: clone('enrolled', 'enrolled-owner/enrolled-repo', rewrittenRoot) });
  git(['-C', rewritten.path, 'config', 'url.https://github.com/rewritten-owner/.insteadOf', 'https://github.com/enrolled-owner/']);
  home({ projects: [rewritten] }, { root: rewrittenRoot });

  // The first read of this home's list names two candidates, neither under the ID asked for; each reread is its own list.
  const countRoot = join(base, 'count-home');
  const candidates = (/** @type {string} */ firstId, /** @type {string} */ secondId) => [['first', firstId], ['second', secondId]]
    .map(([name, repositoryId]) => entry({ name, path: join(countRoot, 'projects', name), repositoryId }));
  home({ projects: candidates('R_first', 'R_second') }, { root: countRoot });
  const firstAdmits = JSON.stringify({ projects: candidates('R_asked', 'R_second') });
  const secondAdmits = JSON.stringify({ projects: candidates('R_first', 'R_asked') });
  const rereads = (/** @type {(string | undefined)[]} */ ...lists) => (/** @type {number} */ read, /** @type {unknown} */ text) => {
    if (read === 0) return text;
    const list = lists[read - 1];
    if (list === undefined) throw new Error('the list cannot be reread');
    return list;
  };

  const notCoordinated = 'project "idle" is not marked "coordinated": true';
  const noneBound = (/** @type {string} */ id, asked = root) => ({ use: 'refused', home: asked, cause: `0 enrolled projects of ${asked} record the repository ID ${id}` });
  const expected = {
    'clone: usable': { use: 'usable', home: root, entry: enrolled, repositoryId: 'R_enrolled' },
    'clone: refused': { use: 'refused', home: root, cause: `${listOf(root)}: ${notCoordinated}` },
    'clone: unlisted': { use: 'unlisted', home: root, cause: `${listOf(root)}: no project's clone is ${otherOriginClone}` },
    'name: usable': { use: 'usable', home: root, entry: enrolled, boardRepository: 'enrolled-repo' },
    'name: refused': { use: 'refused', home: root, cause: `${listOf(root)}: ${notCoordinated}` },
    'name: uncoordinated, asked without enrolledOnly': { use: 'usable', home: root, entry: uncoordinated, boardRepository: 'idle-repo' },
    'name: unlisted': { use: 'unlisted', home: root, cause: `${listOf(root)}: no project is named "absent"` },
    'name: wrong origin': { use: 'refused', home: root,
      cause: `${listOf(root)}: project "enrolled"'s clone origin is enrolled-owner/other-repo, not enrolled-owner/enrolled-repo` },
    'name: wrong startup origin': { use: 'refused', home: root,
      cause: `${listOf(root)}: project "enrolled"'s clone fetch origin does not name enrolled-owner/enrolled-repo` },
    'name: another board owner': { use: 'refused', home: otherOwner,
      cause: `${listOf(otherOwner)}: project "enrolled"'s repository owner other-owner is not its board owner enrolled-owner` },
    'name: startup sees every listed clone': {
      answer: { use: 'usable', home: startupHome, entry: aliased, boardRepository: 'enrolled-repo' },
      calls: [[enrolledAlias, [enrolledAlias, realpathSync.native(enrolledClone), idleFolder, realpathSync.native(idleFolder)]]],
    },
    'name: an error the callback throws': 'the same error',
    'name: usable from listHome': { use: 'usable', home: listless, entry: { ...placed, path: join(listless, 'projects', 'placed') }, boardRepository: 'enrolled-repo' },
    'name: unlisted in listHome': { use: 'unlisted', home: listless, cause: `${listOf(listHome)}: no project is named "absent"` },
    'name with clone: its clone': { use: 'usable', home: root, entry: enrolled, boardRepository: 'enrolled-repo' },
    'name with clone: another folder': { use: 'refused', home: root, cause: `--clone ${otherOriginClone} is not project "enrolled"'s clone ${enrolled.path}` },
    'name with clone: a rewritten effective origin': { use: 'refused', home: rewrittenRoot,
      cause: 'git sends project "enrolled"\'s clone origin somewhere other than enrolled-owner/enrolled-repo' },
    'repositoryId: usable': { use: 'usable', home: root, entry: enrolled },
    'repositoryId: refused': { use: 'refused', home: root, cause: notCoordinated },
    'repositoryId: unlisted': { use: 'unlisted', home: root, cause: ANY_TEXT },
    // This list's entries record no ID, so an undefined one must not match them.
    'repositoryId: undefined': { use: 'unlisted', home: startupHome, cause: ANY_TEXT },
    'bound: one match': { use: 'usable', home: root, entry: enrolled, repositoryId: 'R_enrolled' },
    'bound: an uncoordinated entry': { ...noneBound('R_idle', loneRoot), reads: 1 },
    'bound: a coordinated entry at a wrong path': noneBound('R_moved'),
    'bound: an absent ID': noneBound('R_absent'),
    'bound, row A: both rereads admit the ID': { use: 'refused', home: countRoot,
      cause: `2 enrolled projects of ${countRoot} record the repository ID R_asked`, reads: 3 },
    'bound, row B: the first reread throws, the second admits the ID': { use: 'usable', home: countRoot, entry: candidates('R_first', 'R_asked')[1],
      repositoryId: 'R_asked', reads: 3 },
    'homeProjectUses: in list order, on coordination alone': [
      { use: 'usable', home: root, entry: enrolled },
      { use: 'refused', home: root, entry: uncoordinated, cause: notCoordinated },
      { use: 'usable', home: root, entry: moved },
    ],
    'homeProjectUses: no list': null,
  };
  const bound = (/** @type {string} */ id, asked = root) => use(asked, { bound: id, runtimes: ['claude'] });
  const counted = (/** @type {(string | undefined)[]} */ ...lists) => withListReads(t, countRoot,
    () => use(countRoot, { bound: 'R_asked', runtimes: ['claude'] }), rereads(...lists));
  assert.deepEqual(answersOf({
    'clone: usable': () => use(root, { clone: enrolled.path, runtimes: ['claude'] }),
    'clone: refused': () => use(root, { clone: uncoordinated.path, runtimes: ['claude'] }),
    'clone: unlisted': () => use(root, { clone: otherOriginClone, runtimes: ['claude'] }),
    'name: usable': () => use(root, { name: 'enrolled', enrolledOnly: true, git: fakeOrigin('enrolled-owner/enrolled-repo') }),
    'name: refused': () => use(root, { name: 'idle', enrolledOnly: true, git: fakeOrigin('enrolled-owner/idle-repo') }),
    'name: uncoordinated, asked without enrolledOnly': () => use(root, { name: 'idle', enrolledOnly: false, git: fakeOrigin('enrolled-owner/idle-repo') }),
    'name: unlisted': () => use(root, { name: 'absent', enrolledOnly: true }),
    'name: wrong origin': () => use(root, { name: 'enrolled', enrolledOnly: true, git: fakeOrigin('enrolled-owner/other-repo') }),
    'name: wrong startup origin': () => use(root, { name: 'enrolled', enrolledOnly: true, startupOrigin: () => originOf('enrolled-owner/other-repo') }),
    'name: another board owner': () => use(otherOwner, { name: 'enrolled', enrolledOnly: true, git: fakeOrigin('other-owner/enrolled-repo') }),
    'name: startup sees every listed clone': () => {
      /** @type {unknown[][]} */
      const calls = [];
      const startupOrigin = (/** @type {unknown[]} */ ...args) => {
        calls.push(args);
        return originOf('enrolled-owner/enrolled-repo');
      };
      return { answer: use(startupHome, { name: 'enrolled', enrolledOnly: true, startupOrigin }), calls };
    },
    'name: an error the callback throws': () => {
      const startupOrigin = () => {
        throw callbackError;
      };
      try {
        return use(root, { name: 'enrolled', enrolledOnly: true, startupOrigin });
      } catch (error) {
        return error === callbackError ? 'the same error' : 'another error';
      }
    },
    'name: usable from listHome': () => use(listless, { name: 'placed', enrolledOnly: true, listHome, git: fakeOrigin('enrolled-owner/enrolled-repo') }),
    'name: unlisted in listHome': () => use(listless, { name: 'absent', enrolledOnly: true, listHome }),
    'name with clone: its clone': () => use(root, { name: 'enrolled', enrolledOnly: true, clone: enrolled.path }),
    'name with clone: another folder': () => use(root, { name: 'enrolled', enrolledOnly: true, clone: otherOriginClone }),
    'name with clone: a rewritten effective origin': () => use(rewrittenRoot, { name: 'enrolled', enrolledOnly: true, clone: rewritten.path }),
    'repositoryId: usable': () => use(root, { repositoryId: 'R_enrolled' }),
    'repositoryId: refused': () => withoutListPath(use(root, { repositoryId: 'R_idle' })),
    'repositoryId: unlisted': () => anyCause(use(root, { repositoryId: 'R_absent' })),
    'repositoryId: undefined': () => anyCause(use(startupHome, { repositoryId: undefined })),
    'bound: one match': () => bound('R_enrolled'),
    'bound: an uncoordinated entry': () => withListReads(t, loneRoot, () => bound('R_idle', loneRoot)),
    'bound: a coordinated entry at a wrong path': () => bound('R_moved'),
    'bound: an absent ID': () => bound('R_absent'),
    'bound, row A: both rereads admit the ID': () => counted(firstAdmits, secondAdmits),
    'bound, row B: the first reread throws, the second admits the ID': () => counted(undefined, secondAdmits),
    'homeProjectUses: in list order, on coordination alone': () => lookup.homeProjectUses(root)?.map(withoutListPath),
    'homeProjectUses: no list': () => lookup.homeProjectUses(listless),
  }), expected);
});

// A first commit, so a worktree can be added and a ref can name it.
function commit(folder) {
  git(['-C', folder, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'base']);
}

test("ANTI-REGRESSION: home project use: a job is found only at its Home's worktrees position", () => {
  assertLookupExported();
  const root = join(base, 'job-home');
  const product = clone('enrolled', 'enrolled-owner/enrolled-repo', root);
  commit(product);
  const enrolled = entry({ path: product, repositoryId: 'R_enrolled' });
  const noId = entry({ name: 'no-id', path: join(root, 'projects', 'no-id') });
  const plain = { ...idleEntry, name: 'plain', path: join(root, 'projects', 'plain') };
  home({ projects: [enrolled, noId, plain] }, { root });
  git(['init', '-q', root]);
  commit(root);
  git(['-C', root, 'update-ref', 'refs/remotes/origin/main', 'HEAD']);
  const jobAt = (/** @type {string[]} */ ...folders) => join(root, ...folders, 'job-7');
  const worktree = jobAt('worktrees', 'enrolled');
  const inClone = jobAt('projects', 'enrolled', '.claude', 'worktrees');
  const scratch = jobAt('scratch', 'enrolled');
  for (const path of [worktree, inClone, scratch]) git(['-C', product, 'worktree', 'add', '-q', '--detach', path]);
  const unregistered = join(root, 'worktrees', 'enrolled', 'job-8');
  mkdirSync(unregistered);

  // A home whose fetched main cannot be read.
  const unfetchedRoot = join(base, 'unfetched-home');
  home({ projects: [entry({ path: join(unfetchedRoot, 'projects', 'enrolled'), repositoryId: 'R_enrolled' })] }, { root: unfetchedRoot });
  git(['init', '-q', unfetchedRoot]);

  const unlisted = { use: 'unlisted', home: root, cause: ANY_TEXT };
  const expected = {
    'worktrees/enrolled/job-7': { use: 'usable', home: root,
      job: { home: root, entry: enrolled, worktree: realpathSync.native(worktree), worklog: join(root, '.claude', 'worklog', 'enrolled') } },
    'projects/enrolled/.claude/worktrees/job-7': unlisted,
    'scratch/enrolled/job-7': unlisted,
    'an unregistered folder': { use: 'refused', home: root,
      cause: `${listOf(root)}: --worktree ${unregistered} is not a registered worktree of the listed project's clone ${product}` },
    'a failed settings read': { threw: 'pre-approved run setting unavailable on fetched main; fetch origin and verify .agents/factory-settings.json on main' },
    'an entry with neither mark': { use: 'refused', home: root, legacy: true, cause: 'project "plain" is not marked "coordinated": true' },
    'a coordinated entry with no ID': { use: 'refused', home: root,
      cause: `${listOf(root)}: project "no-id" records no repositoryId; record the one check-enrollment --project no-id prints` },
    'an absent name': unlisted,
    'admittedOrOrdinary: usable': 'the same answer',
    'admittedOrOrdinary: refused': { threw: 'the check that failed' },
    'admittedOrOrdinary: legacy': null,
    'admittedOrOrdinary: unlisted': null,
  };
  assert.deepEqual(answersOf({
    'worktrees/enrolled/job-7': () => use(root, { job: worktree }),
    'projects/enrolled/.claude/worktrees/job-7': () => anyCause(use(root, { job: inClone })),
    'scratch/enrolled/job-7': () => anyCause(use(root, { job: scratch })),
    'an unregistered folder': () => use(root, { job: unregistered }),
    'a failed settings read': () => use(unfetchedRoot, { job: join(unfetchedRoot, 'worktrees', 'enrolled', 'job-7') }),
    'an entry with neither mark': () => withoutListPath(use(root, { job: jobAt('worktrees', 'plain') })),
    'a coordinated entry with no ID': () => use(root, { job: jobAt('worktrees', 'no-id') }),
    'an absent name': () => anyCause(use(root, { job: jobAt('worktrees', 'absent') })),
    'admittedOrOrdinary: usable': () => {
      const usable = { use: 'usable', home: root };
      return lookup.admittedOrOrdinary(usable) === usable ? 'the same answer' : 'another answer';
    },
    'admittedOrOrdinary: refused': () => lookup.admittedOrOrdinary({ use: 'refused', home: root, cause: 'the check that failed' }),
    'admittedOrOrdinary: legacy': () => lookup.admittedOrOrdinary({ use: 'refused', home: root, cause: 'an old entry', legacy: true }),
    'admittedOrOrdinary: unlisted': () => lookup.admittedOrOrdinary({ use: 'unlisted', home: root, cause: 'no such project' }),
  }), expected);
});

test("ANTI-REGRESSION: home project use: a clone's position is usable where a later entry passes", () => {
  assertLookupExported();
  const root = join(base, 'position-home');
  const projectAt = (/** @type {string} */ name) => join(root, 'projects', name);
  const folder = projectAt('moved');
  mkdirSync(folder, { recursive: true });
  symlinkSync(folder, projectAt('linked'), 'junction');
  const moved = entry({ name: 'moved', path: idleFolder, repositoryId: 'R_moved' });
  const linked = entry({ name: 'linked', path: projectAt('linked'), repositoryId: 'R_linked' });
  const noId = entry({ name: 'no-id', path: projectAt('no-id') });
  const list = { projects: [moved, linked, noId] };
  home(list, { root });
  const anotherHome = home(list);
  const unreadRuntimes = () => {
    throw new Error('the runtimes cannot be read');
  };

  const expected = {
    'a later entry passes': { use: 'usable', home: root, entry: linked, repositoryId: 'R_linked' },
    'another Home': { use: 'unlisted', home: anotherHome, cause: ANY_TEXT },
    'an unmatched folder': { use: 'unlisted', home: root, cause: ANY_TEXT },
    'an entry with no ID': { use: 'refused', home: root, legacy: true, cause: ANY_TEXT },
    'a failed runtimes read': { threw: `${listOf(root)}: the runtimes cannot be read` },
  };
  // The unmatched folder and the entry with no ID are answered before the runtimes are read.
  assert.deepEqual(answersOf({
    'a later entry passes': () => use(root, { position: folder, runtimesOf: claudeOnly }),
    'another Home': () => anyCause(use(anotherHome, { position: folder, runtimesOf: claudeOnly })),
    'an unmatched folder': () => anyCause(use(root, { position: projectAt('unmatched'), runtimesOf: unreadRuntimes })),
    'an entry with no ID': () => anyCause(use(root, { position: noId.path, runtimesOf: unreadRuntimes })),
    'a failed runtimes read': () => use(root, { position: folder, runtimesOf: unreadRuntimes }),
  }), expected);
});

// What `ask` answers where `folder` is replaced by `replacement` once it has been resolved `real` times. The module reads
// `realpathSync.native` at each call, so it sees the change.
const whileReplaced = (t, /** @type {string} */ folder, /** @type {string} */ replacement, /** @type {() => unknown} */ ask, real = 1) => {
  const native = fileSystem.realpathSync.native;
  let resolutions = 0;
  const resolving = t.mock.method(fileSystem.realpathSync, 'native',
    (/** @type {string} */ path) => native(path === folder && resolutions++ >= real ? replacement : path));
  try {
    return ask();
  } finally {
    resolving.mock.restore();
  }
};
const uncoordinatedHome = (/** @type {string} */ name) => {
  // The native long form: the lookup answers with it, and on Windows `base` may keep an 8.3 short name.
  const root = join(realpathSync.native(base), name);
  home({ projects: [entry({ path: join(root, 'projects', 'enrolled'), repositoryId: 'R_enrolled', coordinated: false })] }, { root });
  return root;
};
const jobHomeAt = (/** @type {string} */ name) => {
  const root = uncoordinatedHome(name);
  git(['init', '-q', root]);
  commit(root);
  git(['-C', root, 'update-ref', 'refs/remotes/origin/main', 'HEAD']);
  const folder = join(root, 'worktrees', 'enrolled', 'job-7');
  mkdirSync(folder, { recursive: true });
  return { root, folder };
};

// existing behaviour: the oracle is the job's base, which resolved each position once.
test('ANTI-REGRESSION: home project use: a folder replaced while it is looked up is answered from the one position first read', (t) => {
  const first = jobHomeAt('replaced-first');
  const second = jobHomeAt('replaced-second');
  const root = uncoordinatedHome('replaced-position');
  const cloneFolder = clone('enrolled', 'enrolled-owner/enrolled-repo', root);

  const cause = (/** @type {string} */ asked) => `${listOf(asked)}: project "enrolled" is not marked "coordinated": true`;
  assert.deepEqual(answersOf({
    'a job': () => whileReplaced(t, first.folder, second.folder,
      () => homeProjectModule.admittedHomeJob(first.folder)),
    "a clone's position": () => whileReplaced(t, root, idleFolder,
      () => use(root, { position: cloneFolder, runtimesOf: claudeOnly })),
  }), {
    'a job': { threw: cause(first.root) },
    "a clone's position": { use: 'refused', home: root, cause: cause(root) },
  });
});

// existing behaviour: the oracle is the job's base, which resolved both sides of each comparison.
test("ANTI-REGRESSION: home project use: a folder replaced while it is looked up keeps each check's own fresh read", (t) => {
  assertLookupExported();
  const coordinatedAt = (/** @type {string} */ name) => {
    // The native long form, as in uncoordinatedHome.
    const root = join(realpathSync.native(base), name);
    const enrolled = entry({ path: clone('enrolled', 'enrolled-owner/enrolled-repo', root), repositoryId: 'R_enrolled' });
    home({ projects: [enrolled] }, { root });
    return { root, enrolled };
  };
  const compared = coordinatedAt('fresh-compared');
  const placed = coordinatedAt('fresh-placed');
  const uncoordinated = jobHomeAt('fresh-home');
  const registered = coordinatedAt('fresh-registered');
  git(['init', '-q', registered.root]);
  commit(registered.root);
  git(['-C', registered.root, 'update-ref', 'refs/remotes/origin/main', 'HEAD']);
  commit(registered.enrolled.path);
  const worktree = join(registered.root, 'worktrees', 'enrolled', 'job-7');
  git(['-C', registered.enrolled.path, 'worktree', 'add', '-q', '--detach', worktree]);
  const alias = join(base, 'fresh-registered-alias');
  symlinkSync(worktree, alias, 'junction');

  assert.deepEqual(answersOf({
    // The clone's first two resolutions are the list's uniqueness check and the comparison's first side.
    'a clone, while it is compared': () => whileReplaced(t, compared.enrolled.path, idleFolder,
      () => use(compared.root, { clone: compared.enrolled.path, runtimes: ['claude'] }), 2),
    'a clone, while its place is checked': () => whileReplaced(t, placed.enrolled.path, idleFolder,
      () => homeProjectModule.launchableEntry(placed.enrolled, placed.root, ['claude'])),
    "a job's Home, while it is compared": () => whileReplaced(t, uncoordinated.root, idleFolder,
      () => homeProjectModule.admittedHomeJob(uncoordinated.folder)),
    // Asked through a link, so the real path already captured, which stays registered, differs from the path judged.
    'a job, while its registration is checked': () => whileReplaced(t, alias, idleFolder,
      () => homeProjectModule.admittedHomeJob(alias)),
  }), {
    'a clone, while it is compared': { use: 'unlisted', home: compared.root,
      cause: `${listOf(compared.root)}: no project's clone is ${compared.enrolled.path}` },
    'a clone, while its place is checked': {
      threw: `project "enrolled"'s clone ${placed.enrolled.path} is not the home's ${placed.enrolled.path}` },
    "a job's Home, while it is compared": null,
    'a job, while its registration is checked': {
      threw: `${listOf(registered.root)}: --worktree ${alias} is not a registered worktree of the listed project's clone ${registered.enrolled.path}` },
  });
});

// existing behaviour: the oracle is the job's base, which compared coordinated entries only.
test('ANTI-REGRESSION: home project use: an enrolled clone replaced while it is looked up is found before any uncoordinated project is compared', (t) => {
  const listedBefore = home({ projects: [idleEntry, entry()] });
  const idleAlone = home({ projects: [idleEntry] });
  const enrolling = home({ projects: [entry()] });
  // The base resolves the clone three times up to its match: once for the list's uniqueness check and twice to compare it.
  const found = (/** @type {string[]} */ homes) => whileReplaced(t, enrolledClone, otherOriginClone,
    () => enrollingHome(enrolledClone, homes), 3);

  assert.deepEqual(answersOf({
    'an uncoordinated project listed before it': () => found([listedBefore]),
    'an uncoordinated project in an earlier Home': () => found([idleAlone, enrolling]),
  }), {
    'an uncoordinated project listed before it': { use: 'usable', home: listedBefore, entry: entry() },
    'an uncoordinated project in an earlier Home': { use: 'usable', home: enrolling, entry: entry() },
  });
});

// existing behaviour: the oracle is the job's base. The count is past what Node.js takes as the arguments of one call.
test('ANTI-REGRESSION: home project use: an enrolled clone is found however many projects an earlier Home lists', () => {
  const many = home({ projects: Array.from({ length: 150_000 }, (_, index) => ({ ...idleEntry, name: `idle-${index}`, path: join(base, 'projects', `idle-${index}`) })) });
  const enrolling = home({ projects: [entry()] });

  assert.deepEqual(enrollingHome(enrolledClone, [many, enrolling]), { use: 'usable', home: enrolling, entry: entry() });
});

test('ANTI-REGRESSION: home project use: a checkout is admitted on layout and says so, with or without a list', (t) => {
  assertLookupExported();
  /** @type {Record<string, unknown>} */
  const expected = {};
  /** @type {Record<string, () => unknown>} */
  const rows = {};
  for (const listing of ['no list', 'a list that refuses the project']) {
    const root = join(base, `layout-home-${(homes += 1)}`);
    const product = join(root, 'projects', 'enrolled');
    const path = join(root, 'worktrees', 'enrolled', 'job-7');
    const inClone = join(product, '.claude', 'worktrees', 'job-7');
    const otherTop = join(root, 'worktrees', 'enrolled', 'job-8');
    const otherCommon = join(root, 'projects', 'other', '.git');
    for (const folder of [join(product, '.git'), path, inClone, otherTop, otherCommon]) mkdirSync(folder, { recursive: true });
    if (listing !== 'no list') home({ projects: [entry({ path: product, coordinated: false })] }, { root });
    // What Git answers in a job worktree of the clone, as homeJobWorktrees reads it: `repository` is null for an origin off github.com.
    const answers = { project: 'enrolled', path, top: path, commonDir: join(product, '.git'), head: 'a'.repeat(40), branch: 'refs/heads/job/7', repository: 'enrolled-owner/enrolled-repo' };
    const ask = (/** @type {Partial<Record<keyof typeof answers, string | null>>} */ changed) => use(root, { checkout: { ...answers, ...changed } });

    const usable = { use: 'usable', home: root, basis: 'layout', repository: 'enrolled-owner/enrolled-repo' };
    expected[`${listing}: worktrees/enrolled/job-7`] = { ...usable, reads: 0 };
    rows[`${listing}: worktrees/enrolled/job-7`] = () => withListReads(t, root, () => ask({}));
    expected[`${listing}: projects/enrolled/.claude/worktrees/job-7`] = { ...usable, reads: 0 };
    rows[`${listing}: projects/enrolled/.claude/worktrees/job-7`] = () => withListReads(t, root, () => ask({ path: inClone, top: inClone }));
    const failing = {
      'not its own top': { top: otherTop },
      "another clone's common folder": { commonDir: otherCommon },
      'no job branch': { branch: 'refs/heads/main' },
      'no full commit': { head: 'a'.repeat(39) },
      'no github.com origin': { repository: null },
    };
    for (const [row, changed] of Object.entries(failing)) {
      expected[`${listing}: ${row}`] = { use: 'refused', home: root, cause: ANY_TEXT };
      rows[`${listing}: ${row}`] = () => anyCause(ask(changed));
    }
    expected[`${listing}: refusal causes`] = 1;
    rows[`${listing}: refusal causes`] = () => new Set(Object.values(failing).map((changed) => ask(changed).cause)).size;
  }
  assert.deepEqual(answersOf(rows), expected);
});

test('ANTI-REGRESSION: home project use: a missing, linked or invalid list keeps its present answer', () => {
  assertLookupExported();
  const list = { projects: [entry({ repositoryId: 'R_enrolled' })] };
  const missing = home(null, { agents: 'absent' });
  const linked = home(list, { agents: 'link' });
  const invalid = home({ projects: {} });
  const finds = (/** @type {string} */ root) => ({
    clone: { clone: enrolledClone, runtimes: ['claude'] },
    name: { name: 'enrolled', enrolledOnly: true },
    repositoryId: { repositoryId: 'R_enrolled' },
    position: { position: join(root, 'projects', 'enrolled'), runtimesOf: claudeOnly },
    job: { job: join(root, 'worktrees', 'enrolled', 'job-7') },
    bound: { bound: 'R_enrolled', runtimes: ['claude'] },
  });
  const notHome = { threw: `${listOf(missing)}: ${missing} is not a home: ${join(missing, '.agents')} does not exist` };
  const unlisted = { use: 'unlisted', home: missing, cause: ANY_TEXT };
  const everyFind = (/** @type {string} */ threw) => ({
    clone: { threw }, name: { threw }, repositoryId: { threw }, position: { threw }, job: { threw }, bound: { threw },
  });
  const expected = {
    missing: {
      clone: notHome, name: notHome, repositoryId: unlisted, position: unlisted, job: unlisted,
      bound: { use: 'refused', home: missing, cause: `0 enrolled projects of ${missing} record the repository ID R_enrolled` },
    },
    linked: everyFind(`${listOf(linked)}: ${join(linked, '.agents')} is a symbolic link, so ${linked} is not a home`),
    invalid: everyFind(`${listOf(invalid)}: the list must be an object whose \`projects\` is an array`),
  };
  const answers = (/** @type {string} */ root) => answersOf(Object.fromEntries(Object.entries(finds(root)).map(([find, question]) => [find, () => {
    const answer = use(root, question);
    return answer.use === 'unlisted' ? anyCause(answer) : answer;
  }])));
  assert.deepEqual({ missing: answers(missing), linked: answers(linked), invalid: answers(invalid) }, expected);
});
