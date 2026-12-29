// checkout-context.test.mjs — git's own answer to "is this the root checkout?", on a throwaway
// repository with one linked worktree, so the resolver the hook injects is proven against real git
// rather than against a path convention. Mutation: compare gitDir to itself and the worktree reads
// as the root.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { shortAlias } from './board-toolkit-copy.mjs';
import { checkoutContext, homeJobWorktrees } from './checkout-context.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import { JOB_IDENTITY_ENV, SEAT_ROLE_ENV } from './runtimes.mjs';
import { blockReason } from './unsafe-git.mjs';

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

test('checkoutContext tells the main working tree from a linked worktree, and says when it cannot read the directory', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'checkout-context-'));
  try {
    const root = join(scratch, 'repo');
    mkdirSync(root);
    git(root, 'init', '-q', '-b', 'main');
    git(root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'init');
    const job = join(root, '.claude', 'worktrees', '1170');
    git(root, 'worktree', 'add', '-q', job, '-b', 'worktree-1170');
    mkdirSync(join(root, 'src'));

    const fromRoot = /** @type {NonNullable<ReturnType<typeof checkoutContext>['checkout']>} */ (checkoutContext(root).checkout);
    assert.equal(fromRoot.cwd, root);
    assert.equal(fromRoot.platform, process.platform);
    assert.equal(fromRoot.isRootCheckout(root), true);
    assert.equal(fromRoot.isRootCheckout(join(root, 'src')), true, 'a subdirectory of the root is still the root checkout');
    assert.equal(fromRoot.isRootCheckout(job), false);

    const fromJob = /** @type {NonNullable<ReturnType<typeof checkoutContext>['checkout']>} */ (checkoutContext(job).checkout);
    assert.equal(fromJob.isRootCheckout(job), false);
    assert.equal(fromJob.isRootCheckout(root), true);
    assert.equal(fromJob.isRootCheckout(join(scratch, 'missing')), false, 'a directory git cannot read is not the root');

    const outside = checkoutContext(scratch);
    assert.equal(outside.checkout, undefined);
    assert.match(outside.unresolved, /cannot resolve the working directory/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("homeJobWorktrees lists a job worktree linked to its enrolled clone and leaves out a substitute clone's job worktree with the same branch and origin", () => { // existing behaviour
  const scratch = mkdtempSync(join(tmpdir(), 'checkout-context-'));
  try {
    const clone = (path, origin) => {
      mkdirSync(path, { recursive: true });
      git(path, 'init', '-q', '-b', 'main');
      git(path, 'remote', 'add', 'origin', `https://github.com/${origin}.git`);
      git(path, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'init');
    };
    const root = join(scratch, 'home');
    const jobOf = (project) => join(root, 'projects', project, '.claude', 'worktrees', 'job-5');
    clone(join(root, 'projects', 'alpha'), 'acme/alpha');
    clone(join(root, 'projects', 'beta'), 'acme/beta');
    clone(join(scratch, 'substitute'), 'acme/beta');
    git(join(root, 'projects', 'alpha'), 'worktree', 'add', '-q', jobOf('alpha'), '-b', 'job/5');
    git(join(scratch, 'substitute'), 'worktree', 'add', '-q', jobOf('beta'), '-b', 'job/5');

    const found = homeJobWorktrees(root);
    assert.deepEqual(found.map(({ path, branch, repository }) => ({ path, branch, repository })),
      [{ path: jobOf('alpha'), branch: 'refs/heads/job/5', repository: 'acme/alpha' }],
      'only the worktree linked to its own enrolled clone is listed');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

// Windows' default executable search tries the working directory before PATH, so the guard run in a
// repository holding a git.exe would run it. The planted git.exe is a copy of node, which rejects
// -C, so a checkout read through it would come back unresolved.
// Recurring cost: one copy of the node binary, one node start and one git start, on Windows only.
// Removal condition: remove when checkoutContext no longer spawns git.
test('win32 checkoutContext ignores a git.exe in the working directory', {
  skip: process.platform !== 'win32' && 'the working-directory executable search exists only on Windows',
}, (t) => {
  const nodeDir = dirname(process.execPath);
  if (existsSync(join(nodeDir, 'git.exe'))) {
    t.skip('node shares a directory with git.exe, so no PATH can hold node without it');
    return;
  }
  const gitDir = (process.env.PATH ?? '').split(';').filter(Boolean)
    .find((dir) => existsSync(join(dir, 'git.exe')));
  assert.ok(gitDir, 'no PATH directory holds git.exe');
  const repository = fileURLToPath(new URL('../..', import.meta.url));

  const planted = mkdtempSync(join(tmpdir(), 'checkout-context-'));
  try {
    copyFileSync(process.execPath, join(planted, 'git.exe'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PATH'));
    const moduleUrl = pathToFileURL(fileURLToPath(new URL('./checkout-context.mjs', import.meta.url))).href;
    const r = spawnSync(process.execPath, [
      '--input-type=module',
      '-e',
      `import { checkoutContext } from ${JSON.stringify(moduleUrl)}; console.log('checkout' in checkoutContext(${JSON.stringify(repository)}));`,
    ], { cwd: planted, env: { ...env, PATH: [gitDir, nodeDir].join(';') }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'true');
  } finally {
    rmSync(planted, { recursive: true, force: true });
  }
});

const init = (dir) => {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  commit(dir, '--allow-empty');
  return dir;
};
const initApart = (dir) => {
  git(dirname(dir), 'init', '-q', '-b', 'main', '--separate-git-dir', `${dir}.git`, dir);
  commit(dir, '--allow-empty');
  return dir;
};
const commit = (dir, ...args) => git(dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'x', ...args);
const scratchFolder = (t) => {
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), 'checkout-context-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  return scratch;
};
const put = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
// A clone whose HEAD tree was never fetched. The commit holds a file, because Git builds the empty tree in.
const partialClone = (scratch) => {
  const origin = init(join(scratch, 'origin'));
  put(origin, 'notes.md', 'x');
  git(origin, 'add', '.');
  commit(origin);
  git(origin, 'config', 'uploadpack.allowFilter', 'true');
  const partial = join(scratch, 'partial');
  git(scratch, 'clone', '-q', '--no-checkout', '--filter=tree:0', pathToFileURL(origin).href, partial);
  return partial;
};
const HOME_LIST = '.agents/home-projects.json';
const listing = (...entries) => JSON.stringify({ projects: entries.map(([name, path, coordinated, repositoryId]) => ({
  name, path, repository: `acme/${name}`, repositoryId, board: { tracker: 'github', owner: 'acme', project: 1 }, ...(coordinated && { coordinated }),
})) });
const ROOT_RULE = /in the integration checkout: the root stays on main/;
const FREED_WORK = ['git commit -m x', 'git branch topic', 'git switch -c topic'];
const COMMIT = ['git commit -m x'];
const judged = (operatingRoot, cwd, command) => blockReason(command, checkoutContext(cwd, operatingRoot).checkout);
const refuses = (operatingRoot, cwd, label, commands = FREED_WORK) => {
  for (const command of commands) assert.match(judged(operatingRoot, cwd, command), ROOT_RULE, `${label}: ${command}`);
};
const quiet = (t) => t.mock.method(console, 'error', () => {}).mock;

test("ANTI-REGRESSION: 704 branch work stays refused in the root checkout of the hook's own repository", (t) => {
  const root = init(join(scratchFolder(t), 'own'));
  put(root, HOME_LIST, listing());
  const job = join(root, 'job');
  git(root, 'worktree', 'add', '-q', job, '-b', 'job/1');
  mkdirSync(join(root, 'src'));
  refuses(root, root, 'the root');
  refuses(root, join(root, 'src'), 'a subfolder', COMMIT);
  refuses(job, root, 'a hook installed in a linked worktree', COMMIT);
  assert.equal(judged(root, job, 'git commit -m x'), '', 'a linked worktree stays free');
});

test('ANTI-REGRESSION: 704 branch work stays refused in the root checkout of every project a Home lists', (t) => {
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  const placed = init(join(home, 'projects', 'placed'));
  const aliased = init(join(scratch, 'elsewhere', 'aliased'));
  const absolute = init(join(scratch, 'elsewhere', 'absolute'));
  symlinkSync(aliased, join(home, 'projects', 'aliased'), 'junction');
  put(home, HOME_LIST, listing(['placed', 'projects/placed', true], ['aliased', 'projects/aliased', true], ['absolute', absolute], ['uncloned', 'projects/uncloned']));
  refuses(home, placed, "from the Home's hook, a clone in projects/");
  refuses(home, aliased, "from the Home's hook, the physical path of a clone linked into projects/", COMMIT);
  refuses(home, absolute, "from the Home's hook, an uncoordinated clone listed elsewhere", COMMIT);
  refuses(placed, aliased, "from another project's hook, the physical path of a clone linked into projects/", COMMIT);
});

for (const marker of ['.agents/factory-settings.json', '.agents/factory-manifest.json']) {
  test(`ANTI-REGRESSION: 704 branch work stays refused in the root checkout of a repository carrying ${marker}`, (t) => {
    const scratch = scratchFolder(t);
    const home = init(join(scratch, 'home'));
    put(home, HOME_LIST, listing());
    const carrier = init(join(scratch, 'carrier'));
    put(carrier, marker, '{}');
    refuses(home, carrier, 'on disk only');
    git(carrier, 'add', '.');
    rmSync(join(carrier, marker));
    const inherited = process.env.GIT_INDEX_FILE;
    t.after(() => { if (inherited === undefined) delete process.env.GIT_INDEX_FILE; else process.env.GIT_INDEX_FILE = inherited; });
    process.env.GIT_INDEX_FILE = join(scratch, 'empty-index');
    refuses(home, carrier, 'in the index only, with another index in the environment', COMMIT);
    delete process.env.GIT_INDEX_FILE;
    commit(carrier);
    git(carrier, 'rm', '-q', '--cached', marker);
    refuses(home, carrier, 'in HEAD only', COMMIT);
    git(carrier, 'replace', 'HEAD', 'HEAD~1');
    assert.equal(git(carrier, 'ls-tree', '-r', '--name-only', 'HEAD'), '', 'the plant is live: a read that follows the replacement finds no marker');
    refuses(home, carrier, 'in HEAD only, behind a replacement object', COMMIT);
  });
}

test('ANTI-REGRESSION: 704 branch work stays refused in a root checkout that cannot be shown to be unmanaged', (t) => {
  quiet(t);
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  const vault = init(join(scratch, 'vault'));
  refuses(home, vault, 'a hook that knows no Home');
  put(home, HOME_LIST, '{');
  refuses(home, vault, 'a malformed project list', COMMIT);
  put(home, HOME_LIST, listing());
  for (const [name, value] of [['GIT_DIR', join(home, '.git')], ['GIT_COMMON_DIR', join(vault, '.git')], ['GIT_WORK_TREE', home], ['GIT_REFERENCE_BACKEND', 'files']]) {
    const inherited = process.env[name];
    t.after(() => { if (inherited === undefined) delete process.env[name]; else process.env[name] = inherited; });
    process.env[name] = value;
    refuses(home, vault, `an environment holding ${name}`, COMMIT);
    delete process.env[name];
  }
  refuses(home, partialClone(scratch), 'a partial clone whose HEAD tree would have to be fetched', COMMIT);
  put(vault, '.git/packed-refs', 'no reference');
  refuses(home, vault, 'a repository whose HEAD Git cannot read', COMMIT);
});

test('ANTI-REGRESSION: 704 judging branch work in a repository starts no file monitor that repository names', (t) => {
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  put(home, HOME_LIST, listing());
  const vault = init(join(scratch, 'vault'));
  const started = join(scratch, 'monitor-started');
  put(scratch, 'monitor.sh', `: > '${started}'\nexit 1\n`);
  git(vault, 'config', 'core.fsmonitor', `sh '${join(scratch, 'monitor.sh')}'`);
  git(vault, 'ls-files');
  assert.ok(existsSync(started), 'the plant is live: a plain read of the index starts the monitor');
  rmSync(started);
  for (const command of FREED_WORK) judged(home, vault, command);
  assert.ok(!existsSync(started), 'no monitor started');
});

test('ANTI-REGRESSION: 704 branch work stays refused in a root checkout whose branch file is damaged', (t) => {
  quiet(t);
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  put(home, HOME_LIST, listing());
  const carrier = init(join(scratch, 'carrier'));
  const marker = '.agents/factory-settings.json';
  put(carrier, marker, '{}');
  git(carrier, 'add', '.');
  commit(carrier);
  git(carrier, 'rm', '-q', '--cached', marker);
  rmSync(join(carrier, marker));
  const commands = ['git commit -m x', 'git switch --orphan topic'];
  for (const [damage, content] of [['an empty branch file', ''], ['a branch file holding no object id', 'garbage\n']]) {
    writeFileSync(join(carrier, '.git', 'refs', 'heads', 'main'), content);
    refuses(home, carrier, damage, commands);
  }
  put(carrier, '.git/HEAD', 'ref: refs/heads/main/topic\n');
  refuses(home, carrier, 'a HEAD naming a branch below another branch file', commands);
});

test("ANTI-REGRESSION: 704 branch work stays refused in a root checkout whose own configuration names another repository's files", (t) => {
  const mock = quiet(t);
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  put(home, HOME_LIST, listing());
  const carrier = init(join(scratch, 'carrier'));
  const marker = '.agents/factory-settings.json';
  put(carrier, marker, '{}');
  git(carrier, 'add', '.');
  rmSync(join(carrier, marker));
  const other = init(join(scratch, 'other'));
  refuses(home, carrier, 'as it stands', COMMIT);
  git(carrier, 'config', 'core.worktree', other);
  refuses(home, carrier, "naming another repository's files", COMMIT);
  assert.match(mock.calls.map((call) => call.arguments.join(' ')).join('\n'), /cannot tell whether Fabraik manages .*carrier.*core\.worktree/);
});

test('ANTI-REGRESSION: 704 branch work stays refused in a root checkout whose own configuration names another folder of the same repository', (t) => {
  quiet(t);
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  put(home, HOME_LIST, listing());
  const carrier = initApart(join(scratch, 'carrier'));
  const linked = join(scratch, 'linked');
  git(carrier, 'worktree', 'add', '-q', linked, '-b', 'topic');
  const notes = join(carrier, 'notes');
  mkdirSync(notes);
  const copy = join(scratch, 'copy');
  cpSync(carrier, copy, { recursive: true });
  // On disk only: neither the index nor HEAD tells, so only the folder the configuration hides shows the marker.
  put(carrier, '.agents/factory-settings.json', '{}');
  refuses(home, carrier, 'as it stands', COMMIT);
  for (const [label, folder] of [['naming a linked worktree', linked], ['naming a subfolder', notes], ['naming a copy of the folder', copy]]) {
    git(carrier, 'config', 'core.worktree', folder);
    refuses(home, carrier, label, COMMIT);
  }
});

test('ANTI-REGRESSION: 704 branch work stays refused, with its cause, while the path of a listed project cannot be resolved', {
  skip: process.platform === 'win32' && 'Windows does not refuse a loop of junctions, which leads to no checkout',
}, (t) => {
  const mock = quiet(t);
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  mkdirSync(join(home, 'projects'));
  symlinkSync(join(home, 'projects', 'loop-end'), join(home, 'projects', 'looped'), 'junction');
  symlinkSync(join(home, 'projects', 'looped'), join(home, 'projects', 'loop-end'), 'junction');
  put(home, HOME_LIST, listing(['looped', 'projects/looped', true]));
  const vault = init(join(scratch, 'vault'));
  refuses(home, vault, 'a listed path that loops', COMMIT);
  assert.match(mock.calls.map((call) => call.arguments.join(' ')).join('\n'), /cannot tell whether Fabraik manages .*vault.*ELOOP.*looped/);
});

test('704 a listed clone that is gone keeps no other repository refused', (t) => {
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  mkdirSync(join(home, 'projects'));
  symlinkSync(join(scratch, 'gone'), join(home, 'projects', 'moved'), 'junction');
  put(home, HOME_LIST, listing(['moved', 'projects/moved', true]));
  const vault = init(join(scratch, 'vault'));
  assert.equal(judged(home, vault, 'git commit -m x'), '');
});

test('704 a Home whose Git directory is separate frees a repository its list does not name', (t) => {
  const scratch = scratchFolder(t);
  const home = initApart(join(scratch, 'home'));
  const listed = init(join(scratch, 'listed'));
  put(home, HOME_LIST, listing(['listed', listed]));
  const vault = init(join(scratch, 'vault'));
  assert.equal(judged(home, vault, 'git commit -m x'), '', 'a repository on no list');
  const apart = initApart(join(scratch, 'apart'));
  assert.equal(judged(home, apart, 'git commit -m x'), '', 'a repository on no list whose own Git directory is separate');
  refuses(home, listed, 'the listed clone', COMMIT);
});

// Git prints a checkout's long form, so a list that names it by its 8.3 alias still lists it.
test('short name: 704 branch work stays refused in the root checkout of a project a Home lists by its 8.3 alias', {
  skip: process.platform !== 'win32' && 'only Windows gives a folder an 8.3 short name',
}, (t) => {
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  const listed = init(join(scratch, 'a-long-project-folder'));
  const alias = shortAlias(t, listed);
  if (alias === undefined) return;
  put(home, HOME_LIST, listing(['listed', alias]));
  refuses(home, listed, 'the listed clone');
});

test('ANTI-REGRESSION: 704 branch work stays refused in the root checkout of a project a Home lists in another letter case', (t) => {
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  const listed = init(join(scratch, 'Widget'));
  const other = join(scratch, 'widget');
  if (!existsSync(other)) {
    t.skip('this disk tells letter case apart');
    return;
  }
  put(home, HOME_LIST, listing(['listed', other]));
  refuses(home, listed, 'the listed clone');
});

test('ANTI-REGRESSION: 704 branch work stays refused in the root checkout of a project a Home lists by a link and its parent folder', {
  skip: process.platform === 'win32' && 'Windows drops a link before .. without following it',
}, (t) => {
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  const listed = init(join(scratch, 'disk', 'listed'));
  mkdirSync(join(scratch, 'disk', 'nested'));
  symlinkSync(join(scratch, 'disk', 'nested'), join(home, 'link'), 'junction');
  // Not join, which would remove the part under test.
  put(home, HOME_LIST, listing(['listed', `${home}/link/../listed`]));
  refuses(home, listed, 'the listed clone', COMMIT);
});

test('704 commit, branch and switch pass in the root checkout of a repository Fabraik does not manage', (t) => {
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'homes', 'home'));
  const placed = init(join(home, 'projects', 'placed'));
  const unlisted = init(join(home, 'projects', 'unlisted'));
  put(home, HOME_LIST, listing(['placed', 'projects/placed', true], ['uncloned', 'projects/uncloned']));
  const vault = init(join(scratch, 'vault'));
  put(vault, '.agents', 'a file, so no Fabraik file can stand below it');
  put(scratch, HOME_LIST, '{'); // never read: the hook's checkout stands in homes/, not projects/
  const unborn = join(home, 'private-wiki');
  mkdirSync(unborn);
  git(unborn, 'init', '-q', '-b', 'main');
  const homeJob = join(scratch, 'home-job');
  git(home, 'worktree', 'add', '-q', homeJob, '-b', 'job/1');
  for (const command of FREED_WORK) {
    assert.equal(judged(home, vault, command), '', `outside the Home: ${command}`);
    assert.equal(judged(home, unlisted, command), '', `in the Home's projects/, on no list: ${command}`);
    assert.equal(judged(home, unborn, command), '', `with no commit yet, inside the Home folder: ${command}`);
    assert.equal(judged(homeJob, vault, command), '', `from the hook of the Home's linked worktree: ${command}`);
    assert.equal(judged(placed, vault, command), '', `from the hook of a project in the Home's projects/: ${command}`);
  }
  assert.equal(judged(home, home, `git -C "${vault}" commit -m x`), '', 'reached from the Home root');
  assert.match(judged(home, vault, `git -C "${home}" commit -m x`), ROOT_RULE, 'the Home root reached from it');
});

test('704 a root checkout that cannot be shown to be unmanaged is refused with its cause on stderr', (t) => {
  const mock = quiet(t);
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  const vault = init(join(scratch, 'vault'));
  const causeOf = () => {
    mock.resetCalls();
    assert.match(judged(home, vault, 'git commit -m x'), ROOT_RULE);
    return mock.calls.map((call) => call.arguments.join(' ')).join('\n');
  };
  assert.match(causeOf(), /cannot tell whether Fabraik manages .*vault.* is no Home/);
  put(home, HOME_LIST, '{');
  assert.match(causeOf(), /cannot tell whether Fabraik manages .*vault.*home-projects\.json: the list is not JSON/);
  put(home, HOME_LIST, listing());
  mkdirSync(join(scratch, 'link-target'));
  symlinkSync(join(scratch, 'link-target'), join(vault, '.agents'), 'junction');
  assert.match(causeOf(), /cannot tell whether Fabraik manages .*vault.*\.agents is a link/);
});

// Puts first on PATH a stand-in for a Git older than 2.45: it rejects --no-lazy-fetch as such a Git does, drops
// GIT_NO_LAZY_FETCH, which such a Git ignores, and runs the real Git. home-release.test.mjs keeps its own copy, because
// the test files share no helper module.
const useOlderGit = (t, folder) => {
  const path = process.env.PATH ?? '';
  mkdirSync(folder);
  writeFileSync(join(folder, 'git'), [
    '#!/bin/sh',
    'for arg in "$@"; do',
    '  if [ "$arg" = --no-lazy-fetch ]; then echo "unknown option: --no-lazy-fetch" >&2; exit 129; fi',
    'done',
    'unset GIT_NO_LAZY_FETCH',
    `PATH='${path.replaceAll("'", "'\\''")}'`,
    'export PATH',
    'exec git "$@"',
    '',
  ].join('\n'), { mode: 0o755 });
  t.after(() => { process.env.PATH = path; });
  process.env.PATH = `${folder}${delimiter}${path}`;
};

test('704 a Git too old to refuse a lazy fetch keeps the refusal, names the option and starts no transport', {
  skip: process.platform === 'win32' && 'the stand-in Git is a shell script',
}, (t) => {
  const mock = quiet(t);
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  put(home, HOME_LIST, listing());
  const partial = partialClone(scratch);
  const started = join(scratch, 'transport-started');
  put(scratch, 'upload.sh', `: > '${started}'\nexit 1\n`);
  git(partial, 'config', 'remote.origin.uploadpack', `sh '${join(scratch, 'upload.sh')}'`);
  assert.throws(() => git(partial, 'ls-tree', 'HEAD'));
  assert.ok(existsSync(started), 'the plant is live: a read that may fetch starts the transport');
  rmSync(started);
  refuses(home, partial, 'a partial clone read by this Git', COMMIT);
  assert.ok(!existsSync(started), 'this Git starts no transport');
  useOlderGit(t, join(scratch, 'older-git'));
  refuses(home, partial, 'a partial clone read by an older Git', COMMIT);
  assert.match(mock.calls.map((call) => call.arguments.join(' ')).join('\n'), /cannot tell whether Fabraik manages .*--no-lazy-fetch/);
  assert.ok(!existsSync(started), 'no transport started');
});

// Each hook runs from a disposable Home holding the modules under test.
const TREE = fileURLToPath(new URL('../..', import.meta.url));
const exitsRefused = (run) => run.status === 2;
const HOOKS = {
  Claude: { hook: '.claude/hooks/block-unsafe-git.mjs', payload: (cwd, command) => ({ cwd, tool_input: { command } }), refused: exitsRefused },
  Codex: { hook: '.codex/hooks/block-unsafe-git.mjs', payload: (cwd, cmd) => ({ cwd, tool_input: { cmd } }), refused: exitsRefused },
  Antigravity: {
    hook: 'scripts/antigravity-guard.mjs',
    payload: (cwd, CommandLine) => ({ cwd, toolCall: { name: 'run_command', args: { CommandLine } } }),
    refused: (run) => run.status === 0 && JSON.parse(run.stdout).decision === 'deny',
  },
};
const installHook = (scratch, home, hook) => {
  cpSync(join(TREE, 'scripts', 'lib'), join(home, 'scripts', 'lib'), { recursive: true, filter: (path) => !path.endsWith('.test.mjs') });
  put(home, 'scripts/lib/board-config.mjs', "export const TRACKER = 'github';\n");
  mkdirSync(dirname(join(home, hook)), { recursive: true });
  copyFileSync(join(TREE, hook), join(home, hook));
  // No mark of the session that runs the suite reaches the hook.
  const env = { ...gitEnvironment(), GIT_CONFIG_GLOBAL: join(scratch, 'no-global-config'), GIT_CONFIG_NOSYSTEM: '1' };
  for (const name of [...JOB_IDENTITY_ENV, SEAT_ROLE_ENV, 'CLAUDE_CODE_ENTRYPOINT']) delete env[name];
  return env;
};
for (const [runtime, { hook, payload, refused }] of Object.entries(HOOKS)) {
  // Only the hook's own root lists the repository. Neither target carries a Fabraik file.
  // Recurring cost: one disposable copy of scripts/lib and two short hook starts per runtime, no network.
  test(`704 the ${runtime} hook frees a commit in a repository its own root does not list and refuses it in one it lists`, {
    skip: !existsSync(join(TREE, hook)) && `this tree holds no ${runtime} hook`,
  }, (t) => {
    const scratch = scratchFolder(t);
    const home = init(join(scratch, 'home'));
    const listed = init(join(scratch, 'listed'));
    const unlisted = init(join(scratch, 'unlisted'));
    put(home, HOME_LIST, listing(['listed', listed]));
    const env = installHook(scratch, home, hook);
    const commitIn = (cwd) => spawnSync(process.execPath, [join(home, hook)], { cwd, env, input: JSON.stringify(payload(cwd, 'git commit -m x')), encoding: 'utf8' });
    const freed = commitIn(unlisted);
    assert.deepEqual([freed.status, freed.stdout, freed.stderr], [0, '', '']);
    const held = commitIn(listed);
    assert.ok(refused(held), `${held.status} ${held.stdout} ${held.stderr}`);
    assert.match(held.stdout + held.stderr, ROOT_RULE);
  });

  if (runtime === 'Antigravity') continue;
  // Only the real hook can distinguish a Home subfolder from a nested checkout by Git identity.
  // Recurring cost: one disposable Home, enrolled clone and linked worktree, six hook starts per runtime.
  test(`726 ANTI-REGRESSION: ${runtime} protects the Home root`, {
    skip: !existsSync(join(TREE, hook)) && `this tree holds no ${runtime} hook`,
  }, (t) => {
    const scratch = scratchFolder(t);
    const home = init(join(scratch, 'home'));
    const project = init(join(home, 'projects', 'alpha'));
    const job = join(home, 'worktrees', 'alpha', 'job-726');
    git(project, 'worktree', 'add', '-q', job, '-b', 'job/726');
    const repositoryId = 'R_alpha';
    put(home, HOME_LIST, listing(['alpha', project, true, repositoryId]));
    const unmarked = installHook(scratch, home, hook);
    /** @type {NodeJS.ProcessEnv} */
    const marked = {
      ...unmarked, PRE_APPROVED_RUN_SESSION: '2026-11-04T12:00:00Z', PRE_APPROVED_RUN_CARD: '726', PRE_APPROVED_RUN_REPO: repositoryId,
    };
    const databaseRunner = 'supabase test db'.split(' ')[0];
    const tool = `${databaseRunner} status`;
    const judge = (cwd, command = tool, env = marked) => spawnSync(process.execPath, [join(home, hook)], {
      cwd, env, input: JSON.stringify({ cwd, tool_input: { command } }), encoding: 'utf8',
    });
    const allowed = ({ status, stdout, stderr }) => assert.deepEqual([status, stdout, stderr], [0, '', '']);
    allowed(judge(job));
    allowed(judge(project));
    allowed(judge(home, tool, unmarked));
    if (runtime === 'Codex') allowed(judge(home, `cd "${job}" && ${tool}`));
    else allowed(judge(job, 'mkdir -p tmp/app && cd tmp/app && npm init'));
    for (const cwd of [home, join(home, '.agents')]) {
      const held = judge(cwd);
      assert.equal(held.status, 2, `expected refusal of ${tool} in ${cwd}: ${held.stdout} ${held.stderr}`);
      assert.equal(held.stdout, '');
      assert.match(held.stderr, /Home root/i);
      assert.match(held.stderr, /job worktree/i);
    }
  });
}
