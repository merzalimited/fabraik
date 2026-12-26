// checkout-context.test.mjs — git's own answer to "is this the root checkout?", on a throwaway
// repository with one linked worktree, so the resolver the hook injects is proven against real git
// rather than against a path convention. Mutation: compare gitDir to itself and the worktree reads
// as the root.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { shortAlias } from './board-toolkit-copy.mjs';
import { checkoutContext, homeJobWorktrees } from './checkout-context.mjs';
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
const listing = (...entries) => JSON.stringify({ projects: entries.map(([name, path, coordinated]) => ({
  name, path, repository: `acme/${name}`, board: { tracker: 'github', owner: 'acme', project: 1 }, ...(coordinated && { coordinated }),
})) });
const ROOT_RULE = /in the integration checkout: the root stays on main/;
const FREED_WORK = ['git commit -m x', 'git branch topic', 'git switch -c topic'];
/** @type {(cwd: string, operatingRoot: string) => ReturnType<typeof checkoutContext>} */
const contextFor = checkoutContext;
const judged = (operatingRoot, cwd, command) => blockReason(command, contextFor(cwd, operatingRoot).checkout);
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
  refuses(root, join(root, 'src'), 'a subfolder');
  refuses(job, root, 'a hook installed in a linked worktree');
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
  refuses(home, aliased, "from the Home's hook, the physical path of a clone linked into projects/");
  refuses(home, absolute, "from the Home's hook, an uncoordinated clone listed elsewhere");
  refuses(placed, aliased, "from another project's hook, the physical path of a clone linked into projects/");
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
    refuses(home, carrier, 'in the index only, with another index in the environment');
    delete process.env.GIT_INDEX_FILE;
    commit(carrier);
    git(carrier, 'rm', '-q', '--cached', marker);
    refuses(home, carrier, 'in HEAD only');
  });
}

test('ANTI-REGRESSION: 704 branch work stays refused in a root checkout that cannot be shown to be unmanaged', (t) => {
  quiet(t);
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  const vault = init(join(scratch, 'vault'));
  refuses(home, vault, 'a hook that knows no Home');
  put(home, HOME_LIST, '{');
  refuses(home, vault, 'a malformed project list');
  put(home, HOME_LIST, listing());
  const inherited = process.env.GIT_DIR;
  t.after(() => { if (inherited === undefined) delete process.env.GIT_DIR; else process.env.GIT_DIR = inherited; });
  process.env.GIT_DIR = join(home, '.git');
  refuses(home, vault, 'an environment that points Git at the Home');
  delete process.env.GIT_DIR;
  refuses(home, partialClone(scratch), 'a partial clone whose HEAD tree would have to be fetched');
});

test('ANTI-REGRESSION: 704 checkout, merge, cherry-pick, revert, rebase and am stay refused in the root checkout of a repository Fabraik does not manage', (t) => {
  const scratch = scratchFolder(t);
  const home = init(join(scratch, 'home'));
  put(home, HOME_LIST, listing());
  refuses(home, init(join(scratch, 'vault')), 'an unmanaged repository', ['git checkout -- notes.md', 'git checkout -B main topic',
    'git merge topic', 'git cherry-pick topic', 'git revert HEAD', 'git rebase topic', 'git am patch.mbox']);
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
