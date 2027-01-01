// unsafe-git.test.mjs — mutation-proof unit tests for the PreToolUse(Bash) guard rules.
// Run: node --test scripts/lib/   (or `npm run test:scripts`)
//
// Blocked fixtures check the exact rule reason or its required guidance, including the opening words
// the launcher's witness reads for run sessions, so a refusal by the wrong rule fails the test.

import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shortAlias } from './board-toolkit-copy.mjs';
import { gitEnvironment } from './factory-sync.mjs';
import * as mergeEvidenceModule from './merge-evidence.mjs';
import { blockReason, cleanupPermission, CODEX_HERDR_UNAVAILABLE } from './unsafe-git.mjs';

const REASON_ADMIN = 'gh pr merge --admin merges past the required checks: drop --admin so the checks gate the merge';
const REASON_OTHER_REPOSITORY = 'gh pr ready and gh pr merge run unprompted, so they act only on this repository (AGENTS.md guarantee 1): drop -R, --repo, GH_REPO, GH_HOST and any pull request URL, and name the pull request by number';
const REASON_COMMIT_NO_VERIFY = 'git commit --no-verify skips the pre-commit gates';
const REASON_PUSH_NO_VERIFY = 'git push --no-verify skips the lint pre-push gate';
const REASON_HOOKS_PATH = 'a core.hooksPath override skips the pre-commit and pre-push gates';
const REASON_HOOKS_PATH_CONFIG = 'git config core.hooksPath: only the arming step `git config core.hooksPath .githooks` and a read that ends at the key are allowed; another value or an unset skips the pre-commit and pre-push gates, and git can store a word after the key as the value even when it looks like an option, so put options before the key';
const REASON_PUSH_FORCE = 'git push --force is unsafe (use --force-with-lease for a rebase)';
const REASON_FILTER_BRANCH = 'git filter-branch rewrites history';
const REASON_WORKTREE_RESET = 'git worktree add -B resets the branch to the start point when it already exists, dropping the commits only it held: create a new branch with -b instead';
const REASON_WORKTREE_ADD_FORCE = "git worktree add --force overrides git's refusal to check out a branch another worktree holds or to reuse the path of a missing or locked worktree: free the branch or the path first (git worktree list, git worktree prune), or choose a new one";
const REASON_WORKTREE_ESCAPE = 'git worktree add: a path under .claude/worktrees/ that holds `..` can climb back out of that folder: write it as .claude/worktrees/<name> with no `..`';
const REASON_WORKTREE_REMOVE_FORCE = "git worktree remove --force deletes the worktree's uncommitted and untracked changes, and given twice a locked worktree: commit what it holds or discard it on purpose, unlock it if it is locked, then remove it without --force";

// ── gh pr ready ──────────────────────────────────────────────────────────────

// `--undo` sends a PR BACK to draft: the cost-saving direction, and the only remedy when a PR is
// already ready and a post-ready fix would otherwise burn another metered run.
test('gh pr ready --undo (re-draft, the cost-saving direction) is allowed', () => {
  assert.equal(blockReason('gh pr ready --undo 406'), '');
});

// ── board writes ────────────────────────────────────────────────────────────

// Mutation: make the guard refuse any of these board writes and this goes red.
test('ANTI-REGRESSION: the git guard admits the board writes an agent takes unasked inside the project', () => {
  for (const command of [
    'node scripts/board-move.mjs 12 Ready',
    'node scripts/board-move.mjs --top 12 Ready',
    "gh issue create --title 'Proposed: a follow-up' --body-file card.md",
    'node scripts/board-add.mjs 12 Backlog Workflow',
    'gh issue edit 12 --remove-assignee octocat',
    'gh issue comment 12 --body-file note.md',
  ]) {
    assert.equal(blockReason(command), '', command);
  }
});

// ── git commit / push --no-verify ───────────────────────────────────────────

test('git commit --no-verify is blocked', () => {
  assert.equal(blockReason('git commit --no-verify'), REASON_COMMIT_NO_VERIFY);
  assert.equal(blockReason('Git commit --no-verify'), REASON_COMMIT_NO_VERIFY);
  assert.equal(blockReason('git commit -m x --no-verify'), REASON_COMMIT_NO_VERIFY);
  assert.equal(blockReason('git -C . commit --no-verify -m x'), REASON_COMMIT_NO_VERIFY);
});

test('git commit -m mentioning --no-verify in quoted data is allowed', () => {
  assert.equal(blockReason('git commit -m "mentions --no-verify"'), '');
  assert.equal(blockReason("git commit -m 'never use --no-verify here'"), '');
});

test('git push --no-verify is blocked across direct reordered assignment-led and path-qualified forms', () => {
  const blocked = [
    'git push --no-verify origin HEAD',
    'git push origin HEAD --no-verify',
    'git --no-pager push origin HEAD --no-verify',
    'FOO=1 git push --no-verify origin HEAD',
    '/usr/local/bin/git push --no-verify origin HEAD',
    'git -C . push --no-verify origin HEAD',
    'git --git-dir .git push origin HEAD --no-verify',
  ];
  for (const command of blocked) assert.equal(blockReason(command), REASON_PUSH_NO_VERIFY, command);
});

// A plain `env` prefix runs the git command after it, so every git rule judges that command. An
// unset name is whatever word follows `-u`, and a flag inside an assignment's value is a value, so
// neither is read as a flag of the git command.
test('ANTI-REGRESSION: git behind an env prefix meets the flag, hooks-path and history rules, and an env prefix on an ordinary command passes', () => {
  for (const [reason, commands] of [
    [REASON_PUSH_NO_VERIFY, [
      'env FOO=1 git push --no-verify origin HEAD',
      'env git push --no-verify',
      'env FOO=1 BAR=2 git push origin HEAD --no-verify',
      'npm test && env FOO=1 git push --no-verify',
    ]],
    [REASON_COMMIT_NO_VERIFY, [
      'env FOO=1 git commit --no-verify -m x',
      'env -i -u FOO BAR=1 git commit -m x --no-verify',
    ]],
    [REASON_PUSH_FORCE, [
      'env FOO=1 git push --force origin HEAD',
      'env -i git push -f origin main',
      'env - git push --force',
      'env --ignore-environment git push --force',
      'env -u FOO git push --force',
      'env -uFOO git push --force',
      'env --unset=FOO git push --force',
      'env --unset FOO git push --force',
      'env -- git push --force',
      '/usr/bin/env FOO=1 git push --force',
      'ENV FOO=1 git push --force',
      'FOO=1 env BAR=2 git push --force',
      'env FOO=1 /usr/bin/git push --force',
      'env FOO="a b" git push --force',
    ]],
    [REASON_HOOKS_PATH, [
      'env FOO=1 git -c core.hooksPath=/dev/null push',
      'env FOO=1 git --config-env=core.hooksPath=H push',
    ]],
    [REASON_HOOKS_PATH_CONFIG, [
      'env FOO=1 git config core.hooksPath /dev/null',
      'env FOO=1 git config --unset core.hooksPath',
    ]],
    [REASON_FILTER_BRANCH, [
      'env FOO=1 git filter-branch --tree-filter x',
    ]],
  ]) for (const command of commands) assert.equal(blockReason(command), reason, command);
  for (const command of [
    'env FOO=1 git push origin HEAD',
    'env git status',
    'env FOO=1 git push --force-with-lease origin HEAD',
    'env -i git push --force-with-lease',
    'env FOO=1 git commit -m "mentions --no-verify"',
    'env FOO=1 git config core.hooksPath .githooks',
    'env FOO=1 git config --get core.hooksPath',
    'env FOO=1 npm test',
    'env | grep git',
    'env FOO=1 echo git push --force',
    'echo "env FOO=1 git push --force"',
    // Unsets a variable named git and runs `push`, which is no git command.
    'env -u git push --force',
    // An unset name that looks like a flag is a name, and the command is a plain push or commit.
    'env -u --force git push origin HEAD',
    'env -u --no-verify git commit -m x',
    'env --unset=--force git push origin HEAD',
    'env --unset --no-verify git push origin HEAD',
    // A flag inside an assignment's value is a value.
    'env A=--force git push origin HEAD',
  ]) assert.equal(blockReason(command), '', command);
});

// ── hooks-path override ─────────────────────────────────────────────────────

// Pointing git at other hooks skips the gates exactly as --no-verify does, and git takes the
// setting from an option among git's own, on any subcommand. The value is not judged.
test('ANTI-REGRESSION: a hooks-path override by -c or --config-env is refused, and the arming step and ordinary commands pass', () => {
  for (const command of [
    'git -c core.hooksPath=/dev/null push origin HEAD',
    'git -c core.hooksPath=/dev/null commit -m x',
    'git -c core.hooksPath=/dev/null merge --no-ff feature',
    'Git -c CORE.HOOKSPATH=/dev/null push',
    'git -c core.hooksPath= push',
    'git -c core.hooksPath=.githooks push',
    'git --config-env=core.hooksPath=H push origin HEAD',
    'git --config-env core.hooksPath=H push origin HEAD',
    'git -C . -c user.name=x -c core.hooksPath=/dev/null push',
    '/usr/bin/git -c core.hooksPath=/dev/null push',
    'git status && git -c core.hooksPath=/dev/null push',
  ]) assert.equal(blockReason(command), REASON_HOOKS_PATH, command);
  for (const command of [
    'git push origin HEAD',
    'git commit -m x',
    'git config core.hooksPath .githooks',
    'git config --get core.hooksPath',
    'git -c user.name=x -c user.email=y commit -m z',
    'git -c core.quotePath=false diff',
    'git -c core.hooksPathology=x status',
    'git -C core.hooksPath=/tmp status',
    'git grep -c core.hooksPath= scripts',
    'git commit -m "explain why git -c core.hooksPath=/dev/null push is refused"',
    'git commit -m "core.hooksPath=/dev/null is refused"',
  ]) assert.equal(blockReason(command), '', command);
});

// A stored change disarms the hooks for every later command, in every worktree. The older syntax
// stores the word after the key as the value even when it looks like an option, so the last
// refused row is a write.
test('ANTI-REGRESSION: a stored hooks-path repoint or unset is refused, and the arming step and a read that ends at the key pass', () => {
  for (const command of [
    'git config core.hooksPath /dev/null',
    'git config core.hooksPath /dev/null && git push',
    'git config --local core.hooksPath /tmp/hooks',
    'git config set core.hooksPath /dev/null',
    'git config --unset core.hooksPath',
    'git config unset core.hooksPath',
    'git config --unset-all core.hooksPath',
    'git config --global core.hooksPath /dev/null',
    'git config core.hooksPath "/dev/null"',
    'git -C . config core.hookspath /dev/null',
    'Git config CORE.HOOKSPATH /dev/null',
    'git config core.hooksPath --get',
    'git config --unset core.hooksPath>/dev/null',
    'git config core.hooksPath>/dev/null /dev/null',
    'git config core.hooksPath /dev/null>/dev/null 2>&1',
    'git config --unset-a core.hooksPath',
    'git config --unset-al core.hooksPath',
    'git config core.hooksPath /dev/null # reset',
    String.raw`git config core.hooksPath >/tmp/guard\ #log /dev/null`,
    String.raw`git config core.hooksPath /tmp/my\ #hooks`,
  ]) assert.equal(blockReason(command), REASON_HOOKS_PATH_CONFIG, command);
  for (const command of [
    'git config core.hooksPath .githooks',
    'git config --local core.hooksPath .githooks',
    'git config set core.hooksPath .githooks',
    'git config --get core.hooksPath',
    'git config get core.hooksPath',
    'git config core.hooksPath',
    'git config --get core.hooksPath 2>/dev/null',
    'git config core.hooksPath .githooks > /dev/null 2>&1',
    'git config --show-origin --show-scope --get-all core.hooksPath',
    'git config user.name x',
    'git config --list',
    'git config --get core.hooksPath        # → .githooks',
    'git config --get core.hooksPath>/dev/null',
    'git config core.hooksPath .githooks>/dev/null 2>&1',
    String.raw`git config --get core.hooksPath >/tmp/guard\ log`,
    String.raw`git config --get core.hooksPath >/tmp/guard\ #log`,
  ]) assert.equal(blockReason(command), '', command);
});

// A disposable Home whose enrolled clone is projects/widgets with a job worktree at worktrees/widgets/job-7, and one
// repository outside it.
function enrolledHome(t) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'enrolled-hooks-path-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (cwd, ...args) => childProcess.execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com',
    '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', env: gitEnvironment() });
  const repository = (path) => {
    mkdirSync(path, { recursive: true });
    git(path, 'init', '-q', '-b', 'main');
    git(path, 'commit', '-q', '--allow-empty', '-m', 'root');
    return path;
  };
  const home = repository(join(dir, 'home'));
  mkdirSync(join(home, '.agents'));
  writeFileSync(join(home, '.agents', 'factory-settings.json'), '{"version":1,"runtimes":["claude"]}');
  git(home, 'add', '.agents/factory-settings.json');
  git(home, 'commit', '-q', '-m', 'home settings');
  git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const clone = repository(join(home, 'projects', 'widgets'));
  git(clone, 'remote', 'add', 'origin', ORIGIN_URL);
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'widgets', path: clone,
    repository: 'acme/widgets', repositoryId: ORIGIN_ID, board: { tracker: 'github', owner: 'acme', project: 1 }, coordinated: true }] }));
  const worktree = join(home, 'worktrees', 'widgets', 'job-7');
  git(clone, 'worktree', 'add', '-q', '-b', 'job/7', worktree);
  const other = repository(join(dir, 'other'));
  return { home, clone, worktree, other };
}
// The enrolled refusal names the guarantee it serves and the card's criterion; its other words are the implementation's.
const enrolledReason = (reason) => ({ guarantee: reason.includes('guarantee 1'), criterion: reason.includes('zero Fabraik git settings') });

// new behaviour: card #250 keeps zero Fabraik git settings in an enrolled project, so the arming step the test above
// passes is refused where the checkout is a Home's enrolled clone at projects/<name> or a job worktree Git registers for
// it under worktrees/<name>/, whether the session is in that checkout or names it with -C from the Home root, and
// still passes at the Home root and in any other repository.
// Recurring cost: one disposable home with a clone and a linked worktree, one other repository, no network.
test('ANTI-REGRESSION: the stock hooks-path arming is refused in an enrolled clone and its job worktree and still passes elsewhere', (t) => {
  const { home, clone, worktree, other } = enrolledHome(t);
  const arming = (cwd) => blockReason('git config core.hooksPath .githooks', { cwd, isRootCheckout: (path) => path === cwd, platform: process.platform });
  // A Home job's session runs from the Home root and names the checkout with -C.
  const armingFromHome = (target) => blockReason(`git -C ${target} config core.hooksPath .githooks`,
    { cwd: home, isRootCheckout: (path) => path === home, platform: process.platform });

  assert.deepEqual({
    clone: enrolledReason(arming(clone)),
    worktree: enrolledReason(arming(worktree)),
    cloneFromHome: enrolledReason(armingFromHome(clone)),
    worktreeFromHome: enrolledReason(armingFromHome(worktree)),
    home: arming(home),
    other: arming(other),
    otherFromHome: armingFromHome(other),
  }, {
    clone: { guarantee: true, criterion: true },
    worktree: { guarantee: true, criterion: true },
    cloneFromHome: { guarantee: true, criterion: true },
    worktreeFromHome: { guarantee: true, criterion: true },
    home: '',
    other: '',
    otherFromHome: '',
  });
});

// existing behaviour: a clone its Home lists with a repositoryId but no longer marks coordinated is not an enrolled
// checkout, so the arming step passes there. Oracle: the card #821 plan's caller table for the git guard.
// Recurring cost: the enrolled home fixture above, no network.
test('ANTI-REGRESSION: the hooks-path arming still passes in a clone and a job worktree their Home refuses', (t) => {
  const { home, clone, worktree } = enrolledHome(t);
  const list = join(home, '.agents', 'home-projects.json');
  const [{ coordinated: _coordinated, ...entry }] = JSON.parse(readFileSync(list, 'utf8')).projects;
  writeFileSync(list, JSON.stringify({ projects: [entry] }));
  const arming = (cwd) => blockReason('git config core.hooksPath .githooks', { cwd, isRootCheckout: (path) => path === cwd, platform: process.platform });
  const armingFromHome = (target) => blockReason(`git -C ${target} config core.hooksPath .githooks`,
    { cwd: home, isRootCheckout: (path) => path === home, platform: process.platform });

  assert.deepEqual({
    clone: arming(clone),
    worktree: arming(worktree),
    cloneFromHome: armingFromHome(clone),
    worktreeFromHome: armingFromHome(worktree),
  }, { clone: '', worktree: '', cloneFromHome: '', worktreeFromHome: '' });
});

// new behaviour: the enrolled refusal serves only the arming step. `--get` and `--get-all` with a value pattern after
// the key read the setting and write nothing, as git's own manual says, so they pass in an enrolled checkout; the
// arming step there stays refused.
// Recurring cost: the enrolled home fixture above, no network.
test('a read of the hooks path with a value filter in an enrolled project checkout is allowed, and the arming step there stays refused', (t) => {
  const { clone, worktree } = enrolledHome(t);
  const judged = (command) => Object.fromEntries([['clone', clone], ['worktree', worktree]].map(([name, cwd]) =>
    [name, blockReason(command, { cwd, isRootCheckout: (path) => path === cwd, platform: process.platform })]));
  assert.deepEqual({
    get: judged('git config --get core.hooksPath .githooks'),
    getAll: judged('git config --get-all core.hooksPath .githooks'),
  }, { get: { clone: '', worktree: '' }, getAll: { clone: '', worktree: '' } });
  const arming = judged('git config core.hooksPath .githooks');
  assert.deepEqual({ clone: enrolledReason(arming.clone), worktree: enrolledReason(arming.worktree) },
    { clone: { guarantee: true, criterion: true }, worktree: { guarantee: true, criterion: true } });
});

// Git takes the first word that is neither an option nor an option's value as the key, so the
// hooks path named after another key is data. A command the guard cannot read in full as written
// is judged by the stored rule above, never exempted.
test('ANTI-REGRESSION: a config command whose own key is another setting passes, and one that writes or unsets the hooks path or cannot be read stays refused', () => {
  for (const command of [
    'git config --unset user.name core.hooksPath',
    'git config --unset-all user.name core.hooksPath',
    'git config --local --unset user.name core.hooksPath',
    'git config --global --unset-all user.name core.hooksPath',
    'git config --system --unset user.name core.hooksPath',
    'git config --replace-all user.name core.hooksPath old',
    'git config user.name core.hooksPath old',
    'git config --add user.name core.hooksPath extra',
    'git config unset --value core.hooksPath user.name',
    'git config unset user.name core.hooksPath',
    'git config set --all user.name core.hooksPath extra',
    'git config --default core.hooksPath --get user.name',
    'git config --file other.cfg --unset user.name core.hooksPath',
    'git config -f other.cfg --unset user.name core.hooksPath',
    'git config --file=other.cfg --unset user.name core.hooksPath',
    'git config --type path --unset user.name core.hooksPath',
    'git config --fixed-value --unset user.name core.hooksPath',
    'git config --unset user.name core.hooksPath 2>/dev/null',
    'git config --unset user.name core.hooksPath # tidy',
    'git -C . config --unset user.name core.hooksPath',
    'git config --unset user.name "core.hooksPath"',
    'git config --file core.hooksPath user.name x',
    'env FOO=1 git config --unset user.name core.hooksPath',
    'git config --unset user.name core.hooksPath\n',
  ]) assert.equal(blockReason(command), '', command);
  // The command's own key is the hooks path.
  for (const command of [
    'git config --file .git/config core.hooksPath /dev/null',
    'git config -f .git/config core.hooksPath /dev/null',
    'git config --file=.git/config core.hooksPath /dev/null',
    'git config --type path core.hooksPath /dev/null',
    'git config --type=path core.hooksPath /dev/null',
    'git config --fixed-value core.hooksPath x .githooks',
    'git config set --value .githooks core.hooksPath /dev/null',
    'git config --local --replace-all core.hooksPath /dev/null',
    'git config --add core.hooksPath /dev/null',
    'git config --default x --get core.hooksPath y',
    'git config --get core.hooksPath pattern',
    'git config --unset core.hooksPath user.name',
    'git config unset --all core.hooksPath',
    'git config --unset --file other.cfg core.hooksPath',
    'git config set core.hooksPath user.name',
    // `--type` takes `user.name` as its value.
    'git config --type user.name core.hooksPath x',
  ]) assert.equal(blockReason(command), REASON_HOOKS_PATH_CONFIG, command);
  // The reader cannot read the command.
  for (const command of [
    // An abbreviated or unlisted option, and a first word that is no subcommand.
    'git config --fil x.y core.hooksPath /dev/null',
    'git config --unset-a user.name core.hooksPath',
    'git config add core.hooksPath /dev/null',
    'git config --comment note user.name core.hooksPath x',
    'git config --local set core.hooksPath /dev/null',
    'git config rename-section core.hooksPath x',
    // A key with a character outside the key's set.
    'git config --unset branch.job/75.merge core.hooksPath',
    'git config --type --unset user.name core.hooksPath',
    // A variable, a quoted word, a backslash and a glob.
    'git config --unset "$K" core.hooksPath',
    'git config --unset $K core.hooksPath',
    'git config --replace-all "$K" core.hooksPath x',
    'git config -f $F a.b core.hooksPath /dev/null',
    'git config set --value $V g.t core.hooksPath x',
    "git config --unset 'user.name' core.hooksPath",
    'git config --file "my cfg" --unset user.name core.hooksPath',
    String.raw`git config --unset user.na\me core.hooksPath`,
    'git config --unset user.* core.hooksPath',
    // A dash word or a quoted word after the key.
    'git config --unset user.name core.hooksPath --fixed-value',
    'git config --replace-all user.name core.hooksPath "old value"',
    'git config --unset user.name -- core.hooksPath',
    'git config --unset -- user.name core.hooksPath',
    'git config --fixed-value=x user.name core.hooksPath y',
    // A lone `&` is no segment break, and the second command disarms the hooks.
    'git config user.name x & git config core.hooksPath /dev/null',
    'git config --unset user.name & git config core.hooksPath /dev/null',
    'git config --unset user.name core.hooksPath & git config core.hooksPath /dev/null',
    'git config --unset user.name >out&git config core.hooksPath /dev/null',
    // A process substitution runs the disarm.
    'git config --unset user.name >(git config core.hooksPath /dev/null >x)',
    // A combined redirection or a here-string in front of the key, and a descriptor copy.
    'git config >& a.b core.hooksPath /dev/null',
    'git config --unset user.name core.hooksPath 2>&1',
    'git config <<< a.b core.hooksPath /dev/null',
    String.raw`git config --unset user.na\ me core.hooksPath`,
  ]) assert.equal(blockReason(command), REASON_HOOKS_PATH_CONFIG, command);
});

// ── git push --force ────────────────────────────────────────────────────────

test('git push --force and -f are blocked', () => {
  assert.equal(blockReason('git push --force'), REASON_PUSH_FORCE);
  assert.equal(blockReason('GIT push --force'), REASON_PUSH_FORCE);
  assert.equal(blockReason('git push -f origin main'), REASON_PUSH_FORCE);
  assert.equal(blockReason('git --git-dir .git push --force'), REASON_PUSH_FORCE);
  assert.equal(blockReason('git commit -m "x" && git push --force'), REASON_PUSH_FORCE);
  assert.equal(blockReason(String.raw`echo foo\ #; git push --force`), REASON_PUSH_FORCE);
  assert.equal(blockReason("echo foo\\\n#; git push --force"), REASON_PUSH_FORCE);
});

test('git push --force-with-lease is allowed', () => {
  assert.equal(blockReason('git push --force-with-lease'), '');
  assert.equal(blockReason('git push --force-with-lease origin HEAD'), '');
  assert.equal(blockReason('git --git-dir .git push --force-with-lease origin HEAD'), '');
});

test('a quoted span that only mentions a flag is still data', () => {
  assert.equal(blockReason('git commit -m "--force is not for us"'), '');
  assert.equal(blockReason('echo git push --no-verify'), '');
  assert.equal(blockReason('grep -n "git push --no-verify" docs/GUIDE.md'), '');
  assert.equal(blockReason('git commit -m "docs: explain why git push --no-verify is blocked"'), '');
  assert.equal(blockReason('echo "git -C . push --no-verify origin HEAD"'), '');
  assert.equal(blockReason('git commit -m "document git -C . push --no-verify"'), '');
});

// The quote blanker pairs quotes in one left-to-right pass together with the cd/-C path placeholder,
// so a stray apostrophe inside a double-quoted message cannot pair with a later single quote and
// swallow live argv (a separate scan once re-opened the --no-verify and --force rules this way).
test('a stray apostrophe in a message cannot hide a gated flag', () => {
  assert.equal(blockReason(`git commit -m "x -C 'a" --no-verify -m '  x'`), REASON_COMMIT_NO_VERIFY);
  assert.equal(blockReason(`git commit -m "x cd 'a" --no-verify -m ' x'`), REASON_COMMIT_NO_VERIFY);
  assert.equal(blockReason(`git push -m "x -C 'a" --force ' x'`), REASON_PUSH_FORCE);
});

// A backslash outside single quotes makes the next quote a character: it opens and closes nothing in
// the scan or in the blanker, so the commands around it stay live.
test('ANTI-REGRESSION: a backslash-escaped quote opens and closes no span, so it cannot hide a gated command', () => {
  for (const [command, reason] of [
    // The four the escaped-blank comment rule let through.
    ["echo foo\\ #\\\"\ngit push --force\necho \\\"", REASON_PUSH_FORCE],
    ["echo foo\\ #\\\"\ngh pr merge --admin 493\necho \\\"", REASON_ADMIN],
    ["echo foo\\ #\\'\ngh pr merge --admin 493\necho \\'", REASON_ADMIN],
    ["echo foo\\ #\\\"\ngit commit -m x --no-verify\necho \\\"", REASON_COMMIT_NO_VERIFY],
    // An escaped quote before a real pair, and one inside a double-quoted span, pair with nothing.
    ["echo \\\" ; gh pr merge --admin 1 ; echo \"x\"", REASON_ADMIN],
    ["echo \"a \\\" b\"; gh pr merge --admin 1; echo \"c \\\" d\"", REASON_ADMIN],
    // The scan's quote state ignores it too, so the comment after it is still a comment.
    ["echo \\\" # don't\ngh pr merge --admin 1\necho 'x'", REASON_ADMIN],
    ["echo \\' # \"\ngh pr merge --admin 1\necho \"x\"", REASON_ADMIN],
    // Inside single quotes the backslash is a character and the quote closes the span.
    ["echo 'a\\' # don't\ngh pr merge --admin 1\necho 'x'", REASON_ADMIN],
    // A message that quotes with escaped quotes is one span, and what it mentions is data.
    ["git commit -m \"say \\\" gh pr merge --admin 1 \\\" here\"", ''],
  ]) assert.equal(blockReason(command), reason, command);
});

// The scan copies a backslash outside single quotes together with the character it escapes and
// reads the pair as nothing, so an escaped `<`, `)` or newline cannot open a heredoc, close
// arithmetic or end the operator line, and a live line cannot be dropped as a body.
test('ANTI-REGRESSION: a backslash-escaped operator character opens no heredoc and closes no arithmetic, so it cannot hide a gated command', () => {
  for (const [command, reason] of [
    // An escaped `<` leaves `<EOF`, an input redirection, and the next line runs.
    ["echo \\\" \\<<EOF\ngh pr merge --admin 493\nEOF", REASON_ADMIN],
    ["echo \\<<EOF\ngit push --force\nEOF", REASON_PUSH_FORCE],
    ["echo \\<<pwd\ngh pr merge --admin 1\npwd", REASON_ADMIN],
    ["echo \\<<EOF\ngit commit -m x --no-verify\nEOF", REASON_COMMIT_NO_VERIFY],
    // An escaped `)` closes no arithmetic, so the `<<` after it is still a shift.
    ["echo $(( (1\\)) << 2 ))\ngh pr merge --admin 1\n2", REASON_ADMIN],
    // An escaped newline continues the operator line: what follows is argv, and the body starts
    // after the next unescaped newline.
    ["cat <<EOF \\\n; gh pr merge --admin 1\nx\nEOF", REASON_ADMIN],
    ["cat <<EOF \\\nEOF\ngh pr merge --admin 1\nEOF", ''],
    // An escaped backslash escapes nothing: the operator after it is real and its body is data.
    ["echo \\\\<<EOF\ngh pr merge --admin 493\nEOF", ''],
  ]) assert.equal(blockReason(command), reason, command);
});

// ── git filter-branch ───────────────────────────────────────────────────────

test('git filter-branch is blocked', () => {
  assert.equal(blockReason('git filter-branch --tree-filter x'), REASON_FILTER_BRANCH);
  assert.equal(blockReason('Git filter-branch --tree-filter x'), REASON_FILTER_BRANCH);
  assert.equal(blockReason('git -C . filter-branch --tree-filter x'), REASON_FILTER_BRANCH);
});

// ── git worktree add and remove ──────────────────────────────────────────────

// Git bundles short options, takes a value glued to -b or -B, and takes a unique prefix of a long
// option, so each plain spelling below resets or forces.
test('ANTI-REGRESSION: a worktree add that resets a branch or forces is refused in every plain spelling git takes', () => {
  for (const [command, reason] of [
    ['git worktree add .claude/worktrees/job-1 -B job/1 abc123', REASON_WORKTREE_RESET],
    ['git worktree add -B job/1 .claude/worktrees/job-1 abc123', REASON_WORKTREE_RESET],
    ['git worktree add ../jobs/1 -B job/1 abc123', REASON_WORKTREE_RESET],
    ['git worktree add -Bjob/1 .claude/worktrees/job-1', REASON_WORKTREE_RESET],
    ['git worktree add -qB job/1 .claude/worktrees/job-1', REASON_WORKTREE_RESET],
    ['git -C /repo worktree add .claude/worktrees/job-1 -B main', REASON_WORKTREE_RESET],
    ['env FOO=1 git worktree add .claude/worktrees/job-1 -B main', REASON_WORKTREE_RESET],
    ['FOO=1 git worktree add ../x -B main', REASON_WORKTREE_RESET],
    ['Git worktree add ../x -B main', REASON_WORKTREE_RESET],
    ['/usr/bin/git worktree add ../x -B main', REASON_WORKTREE_RESET],
    ['npm test && git worktree add ../x -B main', REASON_WORKTREE_RESET],
    ['git worktree add --force .claude/worktrees/job-1 main', REASON_WORKTREE_ADD_FORCE],
    ['git worktree add .claude/worktrees/job-1 main -f', REASON_WORKTREE_ADD_FORCE],
    ['git worktree add -f ../x main', REASON_WORKTREE_ADD_FORCE],
    ['git worktree add --fo ../x main', REASON_WORKTREE_ADD_FORCE],
    ['git worktree add --f ../x main', REASON_WORKTREE_ADD_FORCE],
    ['git worktree add -qf ../x main', REASON_WORKTREE_ADD_FORCE],
    ['git worktree add -df ../x main', REASON_WORKTREE_ADD_FORCE],
    ['git worktree add --force --force ../x main', REASON_WORKTREE_ADD_FORCE],
    ['git worktree add -ff ../x main', REASON_WORKTREE_ADD_FORCE],
    // A value glued to -b is a branch name, so its letters are not options.
    ['git worktree add -bfix/1 ../x main', ''],
    ['git worktree add -bBranch ../x main', ''],
    ['git worktree add --detach ../x main', ''],
    ['git worktree add -d ../x main', ''],
  ]) assert.equal(blockReason(command), reason, command);
});

// new behaviour: `git worktree add .claude/worktrees/*` runs unprompted, so its refusals are a boundary (AGENTS.md
// guarantee 1) and the shell hands git a quoted flag as the flag; a quoted branch name stays an ordinary add.
test('ANTI-REGRESSION: a quoted -B or --force on a worktree add is refused', () => {
  const actual = {};
  const expected = {};
  for (const [command, reason] of [
    ['git worktree add .claude/worktrees/x "-B" main', REASON_WORKTREE_RESET],
    ['git worktree add .claude/worktrees/x "--force" main', REASON_WORKTREE_ADD_FORCE],
    ['git worktree add .claude/worktrees/x -b "job/1" main', ''],
  ]) {
    actual[command] = blockReason(command);
    expected[command] = reason;
  }
  assert.deepEqual(actual, expected);
});

// A `..` step anywhere after the folder can climb out of it, so each is refused.
test('ANTI-REGRESSION: a worktree add path under the job worktrees folder that climbs back out is refused', () => {
  for (const command of [
    'git worktree add .claude/worktrees/../x -b job/1',
    'git worktree add ./.claude/worktrees/.. -b job/1',
    'git worktree add .claude/worktrees/job-1/.. -b job/1',
    'git worktree add .claude/worktrees/../ -b job/1',
    'git worktree add .claude/worktrees/a/../../b -b job/1',
    'git worktree add /repo/.claude/worktrees/../outside -b job/1',
    'git worktree add .claude/worktrees/a/../b -b job/1',
  ]) assert.equal(blockReason(command), REASON_WORKTREE_ESCAPE, command);
});

test('ANTI-REGRESSION: a forced worktree remove is refused, and a plain remove passes', () => {
  for (const [command, reason] of [
    ['git worktree remove --force .claude/worktrees/job-1', REASON_WORKTREE_REMOVE_FORCE],
    ['git worktree remove .claude/worktrees/job-1 -f', REASON_WORKTREE_REMOVE_FORCE],
    ['git worktree remove -ff ../x', REASON_WORKTREE_REMOVE_FORCE],
    ['git worktree remove --fo ../x', REASON_WORKTREE_REMOVE_FORCE],
    ['git -C /repo worktree remove --force x', REASON_WORKTREE_REMOVE_FORCE],
    ['env FOO=1 git worktree remove -f x', REASON_WORKTREE_REMOVE_FORCE],
    ['git worktree remove .claude/worktrees/job-1', ''],
    ['git worktree remove ../repo.job-1170', ''],
  ]) assert.equal(blockReason(command), reason, command);
});

// The forms the resume skill, the sweep and triage manuals and a verifier run; the Codex sibling
// path and a slice path may sit outside the folder.
test('ANTI-REGRESSION: every workflow worktree add form passes, the Codex sibling path and slice paths outside the job worktrees folder included', () => {
  for (const command of [
    'git worktree add .claude/worktrees/job-232 -b job/232 13ecf6a3b1c2d4e5f60718293a4b5c6d7e8f9012',
    'git worktree add ../jobs/232 -b job/232 13ecf6a3b1c2d4e5f60718293a4b5c6d7e8f9012',
    'git worktree add -b slice/232-guard ../slice-232-guard job/232',
    'git worktree add -b slice/232-guard .claude/worktrees/slice-232-guard job/232',
    'git worktree add -b slice/232-guard ../../../.claude/worktrees/slice-232-guard job/232',
    'git worktree add -b slice/232-guard /Users/someone/repo/.claude/worktrees/slice-232-guard job/232',
    'git worktree add -b slice/232-guard "/Users/someone/Claude Code/repo/.claude/worktrees/slice-232-guard" job/232',
    'git worktree add .claude/worktrees/docs-sweep -b docs-sweep/2026-10-12',
    'git worktree add .claude/worktrees/docs-triage -b docs-triage/2026-10-13',
    'git worktree add --detach .claude/worktrees/verify-232 origin/main',
    'git worktree add .claude/worktrees/verify-232 13ecf6a3b1c2d4e5f60718293a4b5c6d7e8f9012',
    'git worktree add ../repo.job-1171 -b job/1171',
    'git worktree list',
    'git worktree prune',
    'echo "git worktree add -B main x"',
    'time git worktree add .claude/worktrees/job-232 -b job/232 abc123',
    'echo "$(git worktree add ../x -b job/1)"',
    // A trailing comment, a quoted redirection target and a redirection glued onto the subcommand are no words of the add.
    'git worktree add .claude/worktrees/job-1 -b job/1 HEAD # create job',
    'git worktree add .claude/worktrees/job-1 -b job/1 HEAD >"$log" 2>&1',
    'git worktree add .claude/worktrees/job-1 -b job/1 HEAD >\'/tmp/a b\' 2>&1',
    'git worktree add>/dev/null .claude/worktrees/job-1 -b job/1 HEAD',
  ]) assert.equal(blockReason(command), '', command);
});

// ── plain and allowed forms ─────────────────────────────────────────────────

test('ordinary git and gh commands pass', () => {
  for (const command of [
    'git status',
    'git -C . status',
    'git -C . push origin HEAD',
    'git push origin HEAD',
    'git -c color.ui=false push origin HEAD',
    'GIT_AUTHOR_NAME=Someone git push origin HEAD',
    'gh pr list',
    'gh pr view 493 --json state',
  ]) assert.equal(blockReason(command), '', command);
});

// A leading variable assignment is part of how a plain command is written, so the rules anchor past
// it; without that, `GH_HOST=x gh pr create` matched no `^gh` rule and slipped through.
test('an assignment prefix does not smuggle a gated invocation past its rule', () => {
  assert.equal(blockReason('GH_TOKEN=abc gh pr merge --admin 406'), REASON_ADMIN);
  assert.equal(blockReason('GH_HOST=github.com gh pr create --draft --title x'), '');
});

// A path-qualified executable is what a PATH lookup resolves to, so every rule anchors on it.
test('a path-qualified git or gh anchors every rule', () => {
  assert.equal(blockReason('/usr/local/bin/gh pr merge --admin 406'), REASON_ADMIN);
  assert.equal(blockReason('/usr/bin/git push --force'), REASON_PUSH_FORCE);
  assert.equal(blockReason('/usr/local/bin/git filter-branch --tree-filter x'), REASON_FILTER_BRANCH);
  assert.equal(blockReason('/usr/local/bin/gh pr create --draft --title x'), '');
  assert.equal(blockReason('echo "/usr/bin/env gh pr merge 1"'), '');
});

// The guard reads only plainly written commands: a gh api call whose jq filter carries an escaped
// quote is ordinary work and passes. This is a command the guard once refused, its names made neutral, and
// refusing it retired the escaped-quote layer; the fixture uses String.raw because a cooked '\"' contains no
// backslash and asserts nothing.
test('ANTI-REGRESSION: the gh api command the escaped-quote layer once refused passes', () => {
  const command = String.raw`cd "/Users/someone/Developer/Claude Code/example-repository/.claude/worktrees/1198" && git branch -m worktree-1198 job/1198 && git log --oneline -1 && (ls node_modules >/dev/null 2>&1 && echo "node_modules present" || echo "need npm ci") && echo "--- board add" && PROJECT_ID=$(gh api graphql -f query='{ user(login:"someone") { projectsV2(first:10) { nodes { id title number } } } }' --jq '.data.user.projectsV2.nodes[] | select(.title | test("Example")) | .id') && echo "project $PROJECT_ID" && ISSUE_ID=$(gh api graphql -f query='{ repository(owner:"someone", name:"example-repository") { issue(number:1198) { id } } }' --jq '.data.repository.issue.id') && gh api graphql -f query="mutation { addProjectV2ItemById(input:{projectId:\"$PROJECT_ID\", contentId:\"$ISSUE_ID\"}) { item { id } } }" --jq '.data.addProjectV2ItemById.item.id' && node scripts/board-move.mjs 1198 Building`;
  assert.equal(blockReason(command), '');
  assert.equal(blockReason(String.raw`gh api graphql -f query='{ viewer { login } }' --jq '.data.viewer.login | "\"" + . + "\""'`), '');
  assert.equal(blockReason(String.raw`git commit -m "quote a \"word\" in the message"`), '');
});

// ── executable names are matched case-insensitively ─────────────────────────
// This Mac's volume is case-insensitive, so `Git` and `GH` run the real binary. Only the name is
// widened: subcommands and flags stay exact (`git COMMIT` and `gh PR` are not commands, `-F` is not
// `-f`). `cd` stays lowercase on purpose: a capitalised `CD` runs /usr/bin/cd in a child process
// and moves nothing, so treating it as a relocation would be the fail-open direction.

test('a capitalised git or gh name is refused exactly as the lowercase form', () => {
  const twins = [
    ['git commit --no-verify', 'GIT commit --no-verify'],
    ['git push --no-verify', 'Git push --no-verify'],
    ['git push --force', 'gIt push --force'],
    ['git push -f', 'Git push -f'],
    ['git filter-branch --tree-filter x', 'GIT filter-branch --tree-filter x'],
    ['gh pr merge --admin 493', 'Gh pr merge --admin 493'],
    ['/usr/bin/git push --force', '/usr/bin/Git push --force'],
  ];
  for (const [lower, upper] of twins) {
    const reason = blockReason(lower);
    assert.ok(reason, lower);
    assert.equal(blockReason(upper), reason, upper);
  }
  // the escape flags are matched exactly as before: a capitalised name does not loosen them
  assert.equal(blockReason('Git push --force-with-lease'), '');
  assert.equal(blockReason('GH pr create --draft --title x'), '');
  // the root-checkout rule anchors on the same name; `CD` is not a relocation, so the walk stays put
  const inRoot = { cwd: '/root', isRootCheckout: (dir) => dir === '/root', platform: process.platform };
  assert.equal(blockReason('Git checkout -b job/1188', inRoot), blockReason('git checkout -b job/1188', inRoot));
  assert.ok(blockReason('CD /job && git commit -m wip', inRoot));
  assert.equal(blockReason('cd /job && git commit -m wip', inRoot), '');
});

test('a quoted or prose mention of Git or GH is still data', () => {
  for (const command of [
    'echo "Git push --force"',
    'git commit -m "Git push --force was refused"',
    "grep -rn 'GH pr merge' docs",
    'echo GIT',
  ]) assert.equal(blockReason(command), '', command);
});

// ── hidden spellings are a known limit ──────────────────────────────────────
// new behaviour: the guard is an accident-catcher, so it reads only plainly written commands (AGENTS.md guarantee 1).
// Each row pairs a spelling it no longer reads, now admitted, with the plain form of the same rule, still refused. The
// odd-blank and quoted-word rows are harmless config commands whose own key is user.name. The Herdr rows run as a
// Codex Herdr terminal whose binding could not be read, which publishes nothing and never clears the marker.
test('a hidden spelling is no longer parsed, and the plain form of the same rule is still refused', () => {
  const NEVER = 'a Herdr job never clears the show-me-first marker: the owner removes it';
  const unbound = { herdrTerminal: true, runUnavailable: CODEX_HERDR_UNAVAILABLE };
  const rows = /** @type {[string, string, string, string, import('./unsafe-git.mjs').BlockOptions?][]} */ ([
    ['a substitution in a double-quoted span', 'echo "$(gh pr merge --admin 1)"', 'gh pr merge --admin 1', REASON_ADMIN],
    ['a worktree add in a substitution', 'echo "$(git worktree add ../x -B main)"', 'git worktree add ../x -B main', REASON_WORKTREE_RESET],
    ['a quoted command word', '"gh" pr merge --admin 1', 'gh pr merge --admin 1', REASON_ADMIN],
    ['the GIT_CONFIG_KEY carrier', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git push origin HEAD', 'git -c core.hooksPath=/dev/null push origin HEAD', REASON_HOOKS_PATH],
    ['the GIT_CONFIG_PARAMETERS carrier', `GIT_CONFIG_PARAMETERS="'core.hooksPath=/dev/null'" git push origin HEAD`, 'git -c core.hooksPath=/dev/null push origin HEAD', REASON_HOOKS_PATH],
    ['a quoted command word elsewhere in a config command', 'git config --unset user.name core.hooksPath && git commit -m "merge"', 'git config --unset core.hooksPath', REASON_HOOKS_PATH_CONFIG],
    ['an odd blank elsewhere in a config command', 'git config --unset user.name core.hooksPath; echo\u00a0done', 'git config --unset core.hooksPath', REASON_HOOKS_PATH_CONFIG],
    ['a word under the job worktrees folder that is not plain', 'git worktree add .claude/worktrees/$NAME -b job/1', 'git worktree add .claude/worktrees/../x -b job/1', REASON_WORKTREE_ESCAPE],
    ['a wrapped push', 'time git push origin job/7', 'git push origin job/7', CODEX_HERDR_UNAVAILABLE, unbound],
    ['the marker behind an env prefix', 'env gh issue edit 7 --remove-label show-me-first', 'gh issue edit 7 --remove-label show-me-first', NEVER, unbound],
    ['the marker in a gh api field', 'gh api -X PATCH repos/acme/widgets/issues/7 -f labels[]=bug', 'gh issue edit 7 --remove-label show-me-first', NEVER, unbound],
    ['the marker in a graphql body', `gh api graphql -f query='mutation { removeLabelsFromLabelable(input: { labelableId: "I_7", labelIds: ["LA_1"] }) { clientMutationId } }'`, 'gh issue edit 7 --remove-label show-me-first', NEVER, unbound],
  ]);
  const actual = {};
  const expected = {};
  for (const [label, hidden, plain, reason, options] of rows) {
    actual[`${label}: ${hidden}`] = blockReason(hidden, undefined, options);
    expected[`${label}: ${hidden}`] = '';
    actual[`${label}, written plainly: ${plain}`] = blockReason(plain, undefined, options);
    expected[`${label}, written plainly: ${plain}`] = reason;
  }
  assert.deepEqual(actual, expected);
});

// ── heredoc bodies are DATA ──────────────────────────────────────────────────
// Found live: the force-push rule blocked the commit message that documented it. A commit body
// describing `git push --force`, or quoting `--draft`, is prose, not an invocation. A guard that
// fires on writing about itself is friction, not safety.

test('a heredoc commit body mentioning a force push is allowed', () => {
  assert.equal(blockReason("git commit -F - <<'EOF'\nfix: git push --force was allowed\nEOF"), '');
  assert.equal(blockReason("cat <<'EOF'\ngit push --no-verify skips local gates\nEOF"), '');
});

test('a real invocation AFTER a heredoc is still blocked', () => {
  assert.equal(blockReason("git commit -F - <<'EOF'\nsome message\nEOF\ngit push --force"), REASON_PUSH_FORCE);
});

// deheredoc removes only a real heredoc body: a body starts after the NEXT unquoted newline (POSIX
// XCU 2.7.4), so words after `<<WORD` on the operator line are argv, and a `<<WORD` mention inside
// quoted prose opens no pairing with a later bare `WORD` line.
test('deheredoc removes only a real heredoc body', () => {
  // Same-line argv after the operator survives to the rules.
  const sameLineArgv = [
    ['git commit <<EOF -m x --no-verify\nbody\nEOF', REASON_COMMIT_NO_VERIFY],
    ['git push <<EOF --force\nbody\nEOF', REASON_PUSH_FORCE],
    ['gh pr merge <<EOF --admin 1\nbody\nEOF', REASON_ADMIN],
    ["git commit <<'EOF' -m x --no-verify\nbody\nEOF", REASON_COMMIT_NO_VERIFY],
    ['git commit <<-EOF -m x --no-verify\n\tbody\n\tEOF', REASON_COMMIT_NO_VERIFY],
  ];
  for (const [command, reason] of sameLineArgv) assert.equal(blockReason(command), reason, command);

  // A `<<WORD` inside quoted prose opens no pairing, so the live command between the mention and a
  // later bare terminator line reaches the rules.
  const quotedProse = [
    ['echo "docs mention <<EOF"\ngit push --force\nEOF', REASON_PUSH_FORCE],
    ["echo 'docs <<EOF'\ngit push --force\nEOF", REASON_PUSH_FORCE],
    ['echo "line1\n<<EOF"\ngit push --force\nEOF', REASON_PUSH_FORCE],
    // `<<<` is a here-STRING, not a here-document, and opens no pairing either.
    ['cat <<<"EOF"\ngit push --force\nEOF', REASON_PUSH_FORCE],
  ];
  for (const [command, reason] of quotedProse) assert.equal(blockReason(command), reason, command);

  // The body starts at the next UNQUOTED newline. A newline INSIDE a quoted argument on the operator
  // line is argv text, not the end of the operator line, so the flags after it survive to the rules
  // (real bash keeps the --no-verify live here).
  const quotedNewlineArgv = [
    ['git commit <<EOF -m "first\nsecond" --no-verify\nbody\nEOF', REASON_COMMIT_NO_VERIFY],
    ["git commit <<EOF -m 'first\nsecond' --no-verify\nbody\nEOF", REASON_COMMIT_NO_VERIFY],
  ];
  for (const [command, reason] of quotedNewlineArgv) assert.equal(blockReason(command), reason, command);

  // A `<<` inside shell arithmetic is a shift and opens no pairing, so a later bare `3` line strips
  // nothing and the push stays live.
  assert.equal(blockReason('echo $((1 << 3))\ngit push --force\n3'), REASON_PUSH_FORCE);
  assert.equal(blockReason('echo $((1 << 3))\ngit push --force'), REASON_PUSH_FORCE);

  // Two heredocs on one line: A's body then B's, both inert, even when body B is a bare gated command.
  assert.equal(blockReason('cat <<A <<B\nprose\nA\ngit push --force\nB'), '');

  // A delimiter with an empty quoted suffix is read by its word characters and paired, so its body,
  // apostrophe included, is dropped and cannot open a span that hides the live command after it.
  assert.equal(blockReason('cat <<EOF""\n\'\nEOF\ngh pr merge --admin 1\necho "\'"'), REASON_ADMIN);

  // Legitimate-heredoc preservation: every shape below is ALLOW and must stay ALLOW.
  const preserved = [
    // unquoted <<EOF prose body
    'cat <<EOF\ngit push --no-verify skips local gates\nEOF',
    // tab-indented <<-EOF
    'git commit -F - <<-EOF\n\tprose --no-verify\n\tEOF',
    // PR body via command substitution
    `gh pr create --draft --title x --body "$(cat <<'EOF'\nwe now require --draft\nEOF\n)"`,
    // heredoc redirected to a file
    "cat > /tmp/x <<'EOF'\ngit push --force\nEOF",
    // operator line with a quoted argument after it
    "git commit -F - <<'EOF' -m 'x'\nprose git push --force\nEOF",
    // apostrophe inside a quoted span before the operator cannot poison quote state
    'echo "it\'s fine" && cat <<EOF\ngit push --force\nEOF',
    // prose mention AND a real heredoc in one command
    'echo "mentions <<EOF" ; git commit -F - <<\'EOF\'\nprose about git push --force\nEOF',
    // two heredocs on one line, both prose
    'cat <<A <<B\nprose git push --force\nA\nprose git push --force\nB',
    // body whose text merely resembles the terminator
    "git commit -F - <<'EOF'\nEOF is the word\nEOF",
    // CRLF line endings still terminate the body (the \\r? tolerance)
    "git commit -F - <<'EOF'\r\nprose git push --force\r\nEOF\r\n",
    // unterminated heredoc strips nothing and stays fail-open on the allowed side
    'cat <<EOF\ngit status',
    // a quoted newline in the message plus a real heredoc: the message is data, the body inert
    "git commit -m \"line1\nline2\" -F - <<'EOF'\nprose about --no-verify\nEOF",
    // a body quoting an escaped quote and a force push is prose
    String.raw`git commit -F - <<'EOF'
prose quoting a \" escape and a git push --force mention
EOF`,
  ];
  for (const command of preserved) assert.equal(blockReason(command), '', command);
});

// ── integration checkout ─────────────────────────────────────────────────────
// The root checkout stays on main; branch work there is refused when the hook says the command
// runs in it. The resolver is injected: git's own answer is exercised in checkout-context.test.mjs.
// Mutation: delete rootCheckoutReason from the segment walk and every refusal below returns ''.
// The walk resolves each hop with node:path, which on Windows yields a drive-letter, backslashed
// path, so the fixture paths are built the same way to match on every platform.

const ROOT = resolve('/Users/someone/Claude Code/repo');
const WORKTREES = join(ROOT, '.claude', 'worktrees');
const JOB = join(WORKTREES, '1170');
const isRootCheckout = (dir) => dir === ROOT || (dir.startsWith(`${ROOT}${sep}`) && !dir.startsWith(`${WORKTREES}${sep}`));
const inRoot = { cwd: ROOT, isRootCheckout, platform: process.platform };
const inJob = { cwd: JOB, isRootCheckout, platform: process.platform };
const rootReason = (subcommand) => `git ${subcommand} in the integration checkout: the root stays on main and nothing is branched, switched, or committed there — open a job checkout with git worktree add and run it from there`;

test('ANTI-REGRESSION: branch work in the root checkout is refused; the same call in a worktree passes', () => {
  const branchWork = {
    'git commit -m "wip"': 'commit',
    'Git commit -m "wip"': 'commit',
    'git checkout -b job/1170': 'checkout',
    'git checkout feature': 'checkout',
    'git checkout -- docs/GUIDE.md': 'checkout',
    'git switch -c job/1170': 'switch',
    'git switch feature': 'switch',
    'git branch job/1170': 'branch',
    'git branch -m old new': 'branch',
    'GIT_AUTHOR_NAME=x git commit -m "wip"': 'commit',
    '/usr/bin/git commit -m "wip"': 'commit',
    'npm test && git commit -m "green"': 'commit',
    'git -C src commit -m "wip"': 'commit',
    'cd src && git commit -m "wip"': 'commit',
    'git switch --detach main': 'switch',
    'git checkout -B main origin/main': 'checkout',
    'git checkout main -- docs/GUIDE.md': 'checkout',
    'git merge job/1170': 'merge',
    'git cherry-pick abc123': 'cherry-pick',
    'git revert HEAD': 'revert',
    'git rebase job/1170': 'rebase',
    'git am patch.mbox': 'am',
  };
  for (const [command, subcommand] of Object.entries(branchWork)) {
    assert.equal(blockReason(command, inRoot), rootReason(subcommand), command);
    assert.equal(blockReason(command, inJob), '', command);
  }
  // The rule sits in front of the others, not in place of them.
  assert.equal(blockReason('git commit --no-verify', inJob), REASON_COMMIT_NO_VERIFY);
});

test('ANTI-REGRESSION: branch work behind an env prefix is refused in the root checkout, and env in front of cd moves nothing', () => {
  const branchWork = {
    'env FOO=1 git commit -m "wip"': 'commit',
    'env git checkout -b job/1170': 'checkout',
    'env -i git switch -c job/1170': 'switch',
    'env FOO=1 git -C src commit -m "wip"': 'commit',
    '/usr/bin/env git rebase job/1170': 'rebase',
  };
  for (const [command, subcommand] of Object.entries(branchWork)) {
    assert.equal(blockReason(command, inRoot), rootReason(subcommand), command);
    assert.equal(blockReason(command, inJob), '', command);
  }
  for (const command of [
    'env FOO=1 git switch main',
    'env git pull --ff-only',
    'env FOO=1 git status',
    `cd "${JOB}" && env FOO=1 git commit -m "wip"`,
    `env FOO=1 git -C "${JOB}" commit -m "wip"`,
  ]) {
    assert.equal(blockReason(command, inRoot), '', command);
  }
  // `env cd` is not read as a move, so the commit is judged where the command started.
  assert.equal(blockReason(`env cd "${JOB}" && git commit -m "wip"`, inRoot), rootReason('commit'));
});

const inUnmanagedRoot = { ...inRoot, isUnmanaged: () => true };

test('ANTI-REGRESSION: 704 checkout, merge, cherry-pick, revert, rebase and am stay refused in the root checkout of a repository Fabraik does not manage', () => {
  const branchWork = {
    'git checkout -- notes.md': 'checkout',
    'git checkout -B main topic': 'checkout',
    'git merge topic': 'merge',
    'git cherry-pick topic': 'cherry-pick',
    'git revert HEAD': 'revert',
    'git rebase topic': 'rebase',
    'git am patch.mbox': 'am',
  };
  for (const [command, subcommand] of Object.entries(branchWork)) {
    assert.equal(blockReason(command, inUnmanagedRoot), rootReason(subcommand), command);
  }
});

test('ANTI-REGRESSION: 704 branch work behind env named by its path stays refused in the root checkout of a repository Fabraik does not manage', () => {
  const branchWork = {
    '/usr/bin/env git commit -m x': 'commit',
    '/usr/bin/env git branch topic': 'branch',
    '/usr/bin/env git switch -c topic': 'switch',
  };
  for (const [command, subcommand] of Object.entries(branchWork)) {
    assert.equal(blockReason(command, inUnmanagedRoot), rootReason(subcommand), command);
  }
});

test('704 the forms of commit, branch and switch an unmanaged root checkout frees and refuses', () => {
  assert.equal(blockReason('git commit --amend -m x', inUnmanagedRoot), '', 'a form that rewrites history');
  assert.equal(blockReason('git switch --discard-changes topic', inUnmanagedRoot), '', 'a form that discards changes');
  assert.equal(blockReason('git commit -m GIT_DIR=notes', inUnmanagedRoot), '', 'an assignment that is only the message');
  assert.equal(blockReason('GIT_AUTHOR_NAME=x git commit -m x', inUnmanagedRoot), rootReason('commit'), 'a variable in front');
  assert.equal(blockReason('env git commit -m x', inUnmanagedRoot), rootReason('commit'), 'the env wrapper in front');
  assert.equal(blockReason('git commit --no-verify -m x', inUnmanagedRoot), REASON_COMMIT_NO_VERIFY);
});

test('pulling main forward, deleting branches, worktree upkeep, and reads pass in the root checkout', () => {
  for (const command of [
    'git pull',
    'git pull --ff-only',
    'git pull --ff-only origin main',
    'git fetch origin',
    'git merge --ff-only origin/main',
    'git switch main',
    'git checkout main',
    'git switch -q main',
    'git checkout -q main',
    'git switch main 2>/dev/null',
    'git checkout main 2>&1',
    'git switch main > /dev/null 2>&1',
    'git switch main &> /dev/null',
    'git switch --no-guess main',
    'git checkout --ignore-other-worktrees main',
    'git switch main && git pull --ff-only',
    'git branch --merged main',
    'git branch --no-merged main',
    'git branch --contains abc123',
    'git branch --list "job/*"',
    'git merge --abort',
    'git rebase --abort',
    'git cherry-pick --quit',
    'git merge-base HEAD main',
    'git merge-base --is-ancestor job/1170 main',
    'git reset --hard origin/main',
    'git clean -fd',
    'git branch -d job/1170',
    'git branch -D job/1170',
    'git branch --delete job/1170',
    'git branch',
    'git branch -a',
    'git branch --show-current',
    'git worktree add ../repo.job-1171 -b job/1171',
    'git worktree remove ../repo.job-1170',
    'git worktree prune',
    'git worktree list',
    'git status',
    'git log --oneline -5',
    'git diff',
    'git rev-parse HEAD',
    'echo "git commit -m wip"',
    'grep -rn "git checkout -b" docs',
  ]) {
    assert.equal(blockReason(command, inRoot), '', command);
  }
});

test('the walk follows cd and git -C, quoted paths with spaces included', () => {
  // From the root into a worktree: allowed.
  assert.equal(blockReason(`cd "${JOB}" && git commit -m "wip"`, inRoot), '');
  assert.equal(blockReason('cd .claude/worktrees/1170 && npm test && git commit -m "wip"', inRoot), '');
  assert.equal(blockReason(`git -C "${JOB}" commit -m "wip"`, inRoot), '');
  // A parenthesised cd never relocates (named fail-closed residual): nothing would restore the
  // directory when the subshell closes, so the whole command is judged where it started.
  assert.equal(blockReason(`(cd '${JOB}' && git switch -c x)`, inRoot), rootReason('switch'));
  assert.equal(blockReason(`(cd '${JOB}' && npm test) && git commit -m "wip"`, inRoot), rootReason('commit'));
  // From a worktree back into the root: refused.
  assert.equal(blockReason(`cd "${ROOT}" && git commit -m "wip"`, inJob), rootReason('commit'));
  assert.equal(blockReason('cd ../../.. && git checkout -b x', inJob), rootReason('checkout'));
  assert.equal(blockReason(`git -C "${ROOT}" switch -c x`, inJob), rootReason('switch'));
  assert.equal(blockReason('git -C .. -C ../.. branch x', inJob), rootReason('branch'));
  // A later cd moves again, and an unresolvable hop does not hide a later absolute one.
  assert.equal(blockReason(`cd "${ROOT}" && cd .claude/worktrees/1170 && git commit -m "wip"`, inJob), '');
  assert.equal(blockReason(`cd "$X" && cd "${ROOT}" && git commit -m "wip"`, inJob), rootReason('commit'));
  // A cd inside a heredoc BODY is inert data: the relocation test reads the deheredoc text, so a
  // worktree commit whose message body mentions `cd /tmp` is not judged as if it were in the root.
  assert.equal(blockReason("cat <<'EOF' > notes.txt\ncd /tmp\nEOF\ngit commit -m wip", inJob), '');
});

test('ANTI-REGRESSION: a cd that could have failed keeps the old directory as a candidate', () => {
  // `;`, a newline, and `||` run on after a failed cd, so the root stays in the set and refuses.
  assert.equal(blockReason('cd .claude/worktrees/gone; git commit -m "wip"', inRoot), rootReason('commit'));
  assert.equal(blockReason('cd .claude/worktrees/gone\ngit commit -m "wip"', inRoot), rootReason('commit'));
  assert.equal(blockReason(`cd "${JOB}"; git commit -m "wip"`, inRoot), rootReason('commit'));
  assert.equal(blockReason(`cd "${JOB}" || exit 1; git commit -m "wip"`, inRoot), rootReason('commit'));
  // A pipeline cd moves nothing.
  assert.equal(blockReason(`cd "${JOB}" | cat && git commit -m "wip"`, inRoot), rootReason('commit'));
  // An unknown candidate beside a known root one does not hide it.
  assert.equal(blockReason('cd "$X"; git commit -m "wip"', inRoot), rootReason('commit'));
  // From a worktree the same shapes stay allowed: no candidate is the root.
  assert.equal(blockReason('cd .claude/worktrees/gone; git commit -m "wip"', inJob), '');
  assert.equal(blockReason(`cd "${JOB}" || exit 1; git commit -m "wip"`, inJob), '');
  // `&&` replaces the set, so a cd into a worktree from the root still passes.
  assert.equal(blockReason(`cd "${JOB}" && git commit -m "wip"`, inRoot), '');
});

test('726 ANTI-REGRESSION: enrolled project tools stay out of the Home root', () => {
  const run = { preApproved: { boundCard: '726' } };
  const enrolled = { ...run, isEnrolledHomeRoot: isRootCheckout };
  const databaseRunner = 'supabase test db'.split(' ')[0];
  const tools = [
    'npm test', 'npx playwright test', 'pnpm install', 'yarn install', 'bun test', 'bunx vitest',
    'pip install .', 'pip3 install .', 'cargo test', 'vitest run', 'jest', 'pytest', 'playwright test',
    'node --test', 'go test ./...', 'python -m pytest', 'python3 -m pytest',
    'aws s3 ls', 'az account show', 'gcloud config list', 'wrangler dev', 'firebase deploy', 'vercel build',
    `${databaseRunner} status`, 'psql -l', 'mysql --version', 'prisma generate',
    'CI=1 npm test', 'env CI=1 pytest', `/usr/local/bin/${databaseRunner} status`,
    'node scripts/run-log.mjs label -- npm test', 'node /home/scripts/run-log.mjs label -- node --test',
  ];
  for (const command of tools) {
    assert.equal(blockReason(command, inJob, enrolled), '', command);
    assert.equal(blockReason(command, inJob), '', `standalone: ${command}`);
    assert.equal(blockReason(command, inJob, run), '', `Home repository job: ${command}`);
  }
  for (const command of [
    `cd "${JOB}" && npm test`, 'cd "$JOB" && npm test', 'cd ../elsewhere && npm test',
    `echo "${databaseRunner} status && npm test"`, 'node scripts/board.mjs --intake',
    'node scripts/owner-queue.mjs', 'hc ls --json', 'git status --short', 'gh issue view 726',
    'cat .claude/worklog/job-726.md', 'bash /tmp/check-project.sh',
  ]) assert.equal(blockReason(command, inRoot, enrolled), '', command);

  const refused = (command, checkout) => {
    const reason = blockReason(command, checkout, enrolled);
    assert.match(reason, /Home root/i, `expected Home root refusal of ${command}`);
    assert.match(reason, /job worktree/i, command);
  };
  for (const command of [
    ...tools, 'cd .agents && npm test', `cd "${JOB}"; npm test`, 'cd "$JOB"; npm test',
    `cd "${JOB}" || npm test`, 'cd .claude/worktrees/gone\nnpm test',
  ]) refused(command, inRoot);
  refused(`cd "${ROOT}" && npm test`, inJob);
});

test('without a checkout context, or at a directory the guard cannot resolve, the rule is not judged', () => {
  assert.equal(blockReason('git commit -m "wip"'), '');
  assert.equal(blockReason('git checkout -b x', undefined), '');
  for (const command of [
    'cd "$JOB" && git commit -m "wip"',
    'cd ~/repo && git commit -m "wip"',
    'cd && git commit -m "wip"',
    'cd - && git commit -m "wip"',
    'git --git-dir=/elsewhere/.git commit -m "wip"',
    'git --work-tree /elsewhere commit -m "wip"',
  ]) {
    assert.equal(blockReason(command, inRoot), '', command);
  }
});

test('the path placeholder carries a real quoted path, spaces and all', () => {
  assert.equal(blockReason(`cd "${ROOT}" && git commit -m "wip"`, inJob), rootReason('commit'));
  assert.equal(blockReason(`git -C "${ROOT}" commit -m "wip"`, inJob), rootReason('commit'));
});

// ── Git Bash paths on Windows ────────────────────────────────────────────────
// Claude Code runs a Bash-tool command on Windows through Git for Windows' bash, whose mount table
// puts each drive at /<letter> and its own install folder at /. The expected paths are written out
// by hand, never derived with node:path. Mutation: drop the drive-path reading and `/c/…` resolves
// to C:\c\…, so the cd into the root from a worktree is allowed.

const WIN_ROOT = 'C:\\Users\\someone\\Claude Code\\repo';
const WIN_JOB = 'C:\\Users\\someone\\Claude Code\\repo\\.claude\\worktrees\\1170';
const winCheckout = (root, cwd) => ({
  cwd,
  platform: /** @type {'win32'} */ ('win32'),
  isRootCheckout: (dir) => dir === root || (dir.startsWith(`${root}\\`) && !dir.startsWith(`${root}\\.claude\\worktrees\\`)),
});

test('ANTI-REGRESSION: on Windows a Git Bash drive path after cd or -C is read as its drive', () => {
  const winJob = winCheckout(WIN_ROOT, WIN_JOB);
  assert.equal(blockReason('cd "/c/Users/someone/Claude Code/repo" && git commit -m "wip"', winJob), rootReason('commit'));
  assert.equal(blockReason('git -C "/c/Users/someone/Claude Code/repo" switch -c x', winJob), rootReason('switch'));
  assert.equal(blockReason('cd "/C/Users/someone/Claude Code/repo" && git commit -m "wip"', winJob), rootReason('commit'));
  const winRoot = winCheckout(WIN_ROOT, WIN_ROOT);
  assert.equal(blockReason('cd "/c/Users/someone/Claude Code/repo/.claude/worktrees/1170" && git commit -m "wip"', winRoot), '');
});

test('on Windows a rooted path other than a drive is an unresolved target', () => {
  const root = 'C:\\srv\\repo';
  assert.equal(blockReason('cd /srv/repo && git commit -m "wip"', winCheckout(root, 'C:\\srv\\repo\\.claude\\worktrees\\1170')), '');
  assert.equal(blockReason('cd /srv/repo; git commit -m "wip"', winCheckout(root, root)), rootReason('commit'));
});

test('on macOS and Linux a /c/ folder is judged as the real folder it names', () => {
  const posixCheckout = (root, cwd) => ({
    cwd,
    platform: /** @type {'linux'} */ ('linux'),
    isRootCheckout: (dir) => dir === root || (dir.startsWith(`${root}/`) && !dir.startsWith(`${root}/.claude/worktrees/`)),
  });
  const root = '/c/Users/someone/repo';
  assert.equal(blockReason('cd /c/Users/someone/repo && git commit -m "wip"', posixCheckout(root, `${root}/.claude/worktrees/1170`)), rootReason('commit'));
  assert.equal(blockReason('cd /c/Users/someone/repo/.claude/worktrees/1170 && git commit -m "wip"', posixCheckout(root, root)), '');
  assert.equal(blockReason('cd /srv/repo && git commit -m "wip"', posixCheckout('/srv/repo', '/srv/repo/.claude/worktrees/1170')), rootReason('commit'));
});


test('cleanup permission grants only the plain trusted-root command', () => {
  const plain = [
    'node scripts/closeout-cleanup.mjs',
    'node scripts/closeout-cleanup.mjs 321 --scratch /tmp/321 --regenerated node_modules',
    '\t node\tscripts/closeout-cleanup.mjs --pr https://github.com/o/r/pull/321 \t',
    'node scripts/closeout-cleanup.mjs --check C:/jobs/test --flag=value_1,@+%=-',
    'node scripts/closeout-cleanup.mjs --unknown',
    'node scripts/closeout-cleanup.mjs --scratch',
  ];
  for (const command of plain) {
    assert.equal(cleanupPermission(command, true), 'allow', command);
    for (const untrusted of [false, undefined, null, 1, 'true', {}]) {
      assert.equal(cleanupPermission(command, untrusted), 'deny', command);
    }
  }
  const directUnsupported = [
    'node scripts/closeout-cleanup.mjs "quoted path"',
    "node scripts/closeout-cleanup.mjs 'quoted path'",
    'node scripts/closeout-cleanup.mjs /tmp/کوردی',
    'node scripts/closeout-cleanup.mjs $TARGET',
    'node scripts/closeout-cleanup.mjs $(echo target)',
    'node scripts/closeout-cleanup.mjs `echo target`',
    'node scripts/closeout-cleanup.mjs a\\ b',
    'node scripts/closeout-cleanup.mjs *',
    'node scripts/closeout-cleanup.mjs > output',
    'node scripts/closeout-cleanup.mjs 321; echo done',
    'node scripts/closeout-cleanup.mjs 321 && echo done',
    'node scripts/closeout-cleanup.mjs 321 | cat',
    'node scripts/closeout-cleanup.mjs 321\necho done',
    'node scripts/closeout-cleanup.mjs 321\n',
    'node scripts/closeout-cleanup.mjs 321\r\n',
    'node scripts/closeout-cleanup.mjs 321 # comment',
  ];
  for (const command of directUnsupported) {
    assert.equal(cleanupPermission(command, true), undefined, command);
    assert.equal(cleanupPermission(command, false), 'deny', command);
  }
  for (const command of [
    undefined, null, 321, {}, [],
    'node /root/scripts/closeout-cleanup.mjs 321',
    'node ./scripts/closeout-cleanup.mjs 321',
    'NODE scripts/closeout-cleanup.mjs 321',
    '/usr/bin/node scripts/closeout-cleanup.mjs 321',
    'node "scripts/closeout-cleanup.mjs" 321',
    'FLAG=1 node scripts/closeout-cleanup.mjs 321',
    'env node scripts/closeout-cleanup.mjs 321',
    'sh -c "node scripts/closeout-cleanup.mjs 321"',
    '(node scripts/closeout-cleanup.mjs 321)',
    'echo $(node scripts/closeout-cleanup.mjs 321)',
    'cd /root && node scripts/closeout-cleanup.mjs 321',
    'node scripts/closeout-cleanup.mjs-other 321',
    'node scripts/closeout-cleanup.mjs; echo done',
    '\nnode scripts/closeout-cleanup.mjs 321',
  ]) {
    assert.equal(cleanupPermission(command, true), undefined, String(command));
    assert.equal(cleanupPermission(command, false), undefined, String(command));
  }
});

// ── retired product manager run session ──────────────────────────────────────

// Oracle: card 770 retires the product manager run, so the option that named its session restricts nothing.
// Mutation: restore the run session refusal in blockReason. Recurring cost: pure calls, no subprocess.
test('ANTI-REGRESSION: the retired product manager option refuses no publish, and every other rule still judges the command', () => {
  const publishing = [
    'git push origin job/1',
    'gh pr create --draft --title x',
    'gh pr ready 406',
    `gh pr merge --auto --squash --delete-branch --match-head-commit ${HEAD_COMMIT} 406`,
  ];
  for (const options of [undefined, { runSession: true }]) {
    for (const command of publishing) assert.equal(blockReason(command, inJob, { ...options, ...CLEAR_PUBLICATION }), '', command);
    // @ts-expect-error card 770's retired runSession option, passed on purpose to prove it restricts nothing
    assert.equal(blockReason('git push --force origin job/1', undefined, options), REASON_PUSH_FORCE);
  }
});

// ── desktop app session whose run mark cannot be read ───────────────────────
// The Claude hook passes `runMarkUnreadable`, the cause, only in the desktop app, where a sidebar card session's mark
// is a line of its saved conversation. The expected texts are the plan's refusal prefixes followed by the cause.
// Recurring cost: pure calls, no subprocess. Remove if the sidebar run route is retired.

test('ANTI-REGRESSION: a desktop app session whose run mark cannot be read publishes nothing, and every other rule still judges it', () => {
  const cause = 'its transcript could not be read (ENOENT)';
  const UNREADABLE = { runMarkUnreadable: cause };
  const PUBLISHES_NOTHING = `a desktop app session whose run mark cannot be read publishes nothing: ${cause}`;
  assert.equal(blockReason('git push origin job/1', inJob, UNREADABLE), PUBLISHES_NOTHING);
  assert.equal(blockReason('gh pr merge 3', inJob, UNREADABLE), PUBLISHES_NOTHING);
  assert.equal(blockReason('git status', inJob, UNREADABLE), '');
  assert.equal(blockReason('git commit --no-verify -m x', inJob, UNREADABLE), REASON_COMMIT_NO_VERIFY);
  assert.equal(blockReason('git push origin job/1', inJob), '');
});

// ── pre-approved run session ─────────────────────────────────────────────────
// The publish check reads git and GitHub through two injected runners, each taking the argument list
// and returning stdout or throwing, as merge-watch's gitExec and ghExec do. The fakes answer only the
// reads the check makes, for a job/7 worktree whose origin is acme/widgets and whose GraphQL card reply
// carries GitHub's own field names, its labels complete and none unless a case gives its own, and record every
// call so a case can say which reads a refusal must come before. The session directory holds the saved write-up of HEAD, clear unless a case gives its
// own, the pull request's head is HEAD and its published body is the clear write-up, and job/7 has no
// open pull request when a push lists them. The expected lines are written by hand from card
// #1201's publish rules. Origin-lookup credential custody also uses an isolated
// builtin execution mock; the Windows executable cases retain their real missing-executable failures.

const PRE_APPROVED = 'a pre-approved run session ';
const RUN_START = '2026-11-04T12:00:00Z';
const ORIGIN_URL = 'https://github.com/acme/widgets.git';
const ORIGIN_ID = 'R_kgDOwidgets';
// HEAD of job/7 and the head of its pull request 12.
const HEAD_COMMIT = '5ca1ab1e'.repeat(5);
const PUSH = 'git push -u origin job/7';
const CREATE = 'gh pr create --draft --title t --body-file b';
const READY = 'gh pr ready 12';
const MERGE = `gh pr merge --auto --squash --delete-branch --match-head-commit ${HEAD_COMMIT} 12`;
const DELIVERY = [PUSH, CREATE, READY, MERGE];
// The run and Herdr push refusals: a push naming any destination but the job's own branch on origin, and a forced refspec.
const OWN_BRANCH = `${PRE_APPROVED}pushes only its own branch job/7 to origin, naming job/7, refs/heads/job/7 or HEAD as the destination`;
const FORCED_REFSPEC = `${PRE_APPROVED}pushes no forced refspec: a leading + overwrites the branch like --force (use --force-with-lease)`;
const PR_VIEW = 'gh pr view 12 --json state,headRefName,baseRefName,headRepository,isCrossRepository,headRefOid';
const isGh = (call) => call.startsWith('gh ');
const isGraphql = (call) => call.startsWith('gh api graphql');
const PINNED_PR_SELECTION = 'repository(owner:$owner,name:$name) { id pullRequest(number:$number) { number state headRefName baseRefName headRepository { id } isCrossRepository headRefOid isDraft autoMergeRequest { enabledAt } isInMergeQueue isMergeQueueEnabled } }';
const CHECKED_SQUASH_READ = 'git --no-replace-objects rev-list --parents -n 1 HEAD';

// The saved write-up of HEAD, in the pull request template's grammar: clear (body B of the plan). It repeats
// merge-evidence.test.mjs's, since importing a test file would run its tests here too, and adds the Reviewed commit line
// a Herdr publication reads.
const REVIEW_FOLDER = `.claude/worklog/job_7-review-${HEAD_COMMIT}`;
// An earlier head of job/7, the version an owner answer can name.
const ANSWERED_COMMIT = 'a11ce5ed'.repeat(5);
// The commit deliver.md's squash makes on fetched main from HEAD_COMMIT, the version its decision card shows.
const SQUASH_COMMIT = '50fa5e1f'.repeat(5);
// One run-log receipt line, as `scripts/run-log.mjs` wrote it: the proof of tests a clear write-up carries.
const RECEIPT = '- 2026-12-03T10:12:17.181Z | lint | `["npm","run","lint"]` | exit 0 | completed=2026-12-03T10:12:29.362Z | elapsedMs=12180.421109 | rerunReason=`null` | temp=cleared-1 | tests=unread | scope=root | head=b52a05635c722577f3b88e4786182737b665827f tree=dirty diff=6e4fc0cda26a1197';
const REVIEW_LINE = 'Review: tier=code rounds=1 raised=0 fixed=0 dismissed=0 deferred=0';
const UNDO_EASY = 'Undo: easy, a later commit reverts it.';
const CLEAR = [
  '## Not done', '', 'Nothing', '',
  '## Merge Danger', '', UNDO_EASY, 'Reach: narrow, one file.', '',
  '## Evidence', '', 'no visual change', '', 'Passed: focused tests and lint.', RECEIPT, 'Failed: none', 'Untested: none',
  `Reviewed commit: ${HEAD_COMMIT}`, '',
  '## Review', '', REVIEW_LINE, '',
].join('\n');
const edit = (body, from, to) => {
  assert.ok(body.includes(from), `the write-up holds ${from}`);
  return body.replace(from, to);
};
// Git's blob hash of `text`, as `hash-object --no-filters` prints it: the sha1 of `blob <byte length>\0<bytes>`.
const blobHash = (text) => {
  const bytes = Buffer.from(text);
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
};
// A card's labels as the card read answers them, on one page.
const labelsOf = (...names) => ({ pageInfo: { hasNextPage: false }, nodes: names.map((name) => ({ name })) });

// A session directory holding `files` in the review folder of HEAD and, given `answered`, those files in the review
// folder of ANSWERED_COMMIT; `cleanup` registers its removal.
function sessionDirectory(files, cleanup, answered) {
  const cwd = realpathSync.native(mkdtempSync(join(tmpdir(), 'pre-approved-session-')));
  cleanup(() => rmSync(cwd, { recursive: true, force: true }));
  const folders = [[REVIEW_FOLDER, files], ...(answered === undefined ? [] : [[`.claude/worklog/job_7-review-${ANSWERED_COMMIT}`, answered]])];
  for (const [folder, held] of folders) {
    mkdirSync(join(cwd, folder), { recursive: true });
    for (const [name, text] of Object.entries(held)) writeFileSync(join(cwd, folder, name), text);
  }
  return cwd;
}
const CLEAR_SESSION = sessionDirectory({ 'body.md': CLEAR }, after);
// merge-evidence.mjs loads in place beside this file, so the checkout holding the running code is read through
// this directory, never the session checkout.
const CODE_DIRECTORY = dirname(fileURLToPath(import.meta.url));
// A card comment as the card read answers it, never edited, so with no editor. The fixture's card holds the acting
// account's own claim, made during the run.
const cardComment = (login, createdAt, body) => ({ author: { login }, editor: null, createdAt, lastEditedAt: null, url: 'https://github.com/acme/widgets/issues/7#issuecomment-1', body });
const claimBy = (login, createdAt) => cardComment(login, createdAt, `Claim: fixture-machine, claude, ${createdAt}`);
const OWN_CLAIM = claimBy('owner', '2026-11-04T12:05:00Z');

/**
 * @typedef {{
 *   commit: string, origHead: string | null, origHeadRefs: string, parents: string[], trees: string[], ancestor: boolean,
 *   hooksPath: string | null, githooks: string[], githooksStatus: string, indexTag: string, fsmonitor: boolean,
 *   prePushExecutable: boolean, top: string, mainHooks: string[][], topHooks: { name: string, file: boolean, executable?: boolean }[],
 *   edited?: string[]
 * }} SquashFixture
 */

/**
 * @typedef {{
 *   start?: string, tracker?: string, boundCard?: string, env?: NodeJS.ProcessEnv, branch?: string, pushUrls?: string,
 *   originPush?: string | { status: number, message: string },
 *   unscopedId?: string, repository?: Record<string, unknown>, pullRequest?: Record<string, unknown>, pinnedPull?: object | Error,
 *   pinnedNumber?: number, gitTop?: string, objectFormat?: string, localHead?: string,
 *   pinnedReads?: string[], issue?: Record<string, unknown>, comments?: object[], viewer?: string, repositoryId?: string,
 *   graphqlError?: string, settingOid?: string, answeredAncestor?: boolean, squash?: Partial<SquashFixture>, cwd?: string,
 *   pullBody?: string | Error, platform?: NodeJS.Platform, pushTarget?: string | null, statuses?: Record<string, string>,
 *   bound?: { repositoryId: string, worktree: () => string },
 *   settingsReads?: { git: (args: string[]) => string, exec: (args: string[]) => string },
 *   carryEvents?: object[], carryNumber?: number
 * }} PreApprovedFixture
 */

// The settings hold's reads where nothing changes the settings file: fetched main and every head list the same settings
// entry and every head is local, origin is acme/widgets, and the pull request a ready or merge names, the current
// branch's 12 where it names none, is that repository's, at HEAD_COMMIT.
const CLEAR_SETTINGS_READS = {
  git: (args) => {
    const call = `git ${args.join(' ')}`;
    if (call === 'git --no-replace-objects rev-parse --verify --quiet refs/remotes/origin/main^{commit}') return `${'a'.repeat(40)}\n`;
    if (args[0] === '--no-replace-objects' && args[1] === 'ls-tree') return `100644 ${'e'.repeat(40)} .agents/factory-settings.json\n`;
    if (args[0] === '--no-replace-objects' && args[1] === 'cat-file' && args[2] === '-e') return '';
    if (call === 'git remote get-url --push --all origin' || call === 'git remote get-url origin') return `${ORIGIN_URL}\n`;
    throw new Error(`unexpected read: ${call}`);
  },
  exec: (args) => {
    const selectors = args.slice(2, -2);
    if (args.join(' ') === `repo view --json id,nameWithOwner,defaultBranchRef -- ${ORIGIN_URL}`) {
      return JSON.stringify({ id: ORIGIN_ID, nameWithOwner: 'acme/widgets', defaultBranchRef: { name: 'main' } });
    }
    if (args[0] === 'pr' && args[1] === 'view' && args.slice(-2).join(' ') === '--json number,headRefOid,url' && selectors.length <= 1) {
      const number = /^[1-9]\d*$/.test(selectors[0] ?? '') ? Number(selectors[0]) : 12;
      return JSON.stringify({ number, headRefOid: HEAD_COMMIT, url: `https://github.com/acme/widgets/pull/${number}` });
    }
    throw new Error(`unexpected read: gh ${args.join(' ')}`);
  },
};
// blockReason's options for a session outside a run whose ready or merge targets a pull request with no settings change.
const CLEAR_PUBLICATION = { publication: CLEAR_SETTINGS_READS };

/**
 * @param {PreApprovedFixture} [fixture]
 * @returns {{ calls: string[], cwd: string, preApproved: import('./unsafe-git.mjs').PreApprovedRun }}
 */
function preApprovedRun({
  start = RUN_START,
  tracker = 'github',
  boundCard,
  env = {},
  branch = 'job/7',
  pushUrls = `${ORIGIN_URL}\n`,
  originPush = { status: 1, message: 'Command failed: git config --get-all remote.origin.push' },
  unscopedId = ORIGIN_ID,
  repository = {},
  pullRequest = {},
  pinnedPull,
  pinnedNumber = 12,
  gitTop,
  objectFormat = 'sha1',
  localHead = HEAD_COMMIT,
  pinnedReads,
  issue = {},
  comments = [OWN_CLAIM],
  viewer = 'owner',
  repositoryId = ORIGIN_ID,
  graphqlError,
  settingOid = 'a'.repeat(40),
  answeredAncestor,
  squash,
  cwd = CLEAR_SESSION,
  pullBody = CLEAR,
  platform = 'linux',
  pushTarget = 'origin/job/7',
  statuses,
  bound,
  settingsReads = CLEAR_SETTINGS_READS,
  carryEvents = [],
  carryNumber = pinnedNumber,
} = {}) {
  const calls = [];
  // Given `squash`, its commit defaults to SQUASH_COMMIT, and it sets parents, tree and ORIG_HEAD: ORIG_HEAD is HEAD_COMMIT (null for
  // none) and no ref is named ORIG_HEAD, the one parent is fetched main, both trees are equal and the first parent is an
  // ancestor of ORIG_HEAD, and the checkout is armed and clean: core.hooksPath is .githooks (null for unset), HEAD's
  // .githooks is fetched main's, .githooks has no change and the session user may execute its pre-push, unless it says
  // otherwise; those two describe the .githooks at the worktree top, `top`, which is `cwd` unless it says otherwise.
  // Below the top, `cwd`'s own .githooks is clean and executable, and a status pathspec reads as Git reads it: `.githooks`
  // from `cwd`, the absolute `<top>/.githooks` as the top's, and `:/.githooks` as the top's unless GIT_LITERAL_PATHSPECS
  // in `env`, the environment the guard runs git with, makes it a literal name no file has. Each object read carries
  // --no-replace-objects, so an object read without it is an unexpected read.
  // Fetched main's .githooks tree is `mainHooks`, [mode, type, oid, name] entries; the top's folder on disk is
  // `topHooks`, the { name, file, executable } entries a recursive walk that follows no symbolic link gives, `file` false
  // for an entry that is neither a regular file nor a folder and `executable` by default whether fetched main's mode for
  // that name is 100755; and `edited` names the top's files whose bytes differ from fetched main's, by default those
  // githooksStatus reports modified, so a same-size edit the index reports clean sets it alone. As Git does, an ls-tree
  // without --full-tree from a `cwd` below the top lists only that folder's part of the tree, which holds nothing here.
  const squashed = /** @type {SquashFixture | undefined} */ (squash === undefined ? undefined : {
    commit: SQUASH_COMMIT, origHead: HEAD_COMMIT, origHeadRefs: '', parents: [settingOid], trees: ['d'.repeat(40), 'd'.repeat(40)], ancestor: true,
    hooksPath: '.githooks', githooks: ['c'.repeat(40), 'c'.repeat(40)], githooksStatus: '', indexTag: 'H', fsmonitor: false, prePushExecutable: true, top: cwd,
    mainHooks: [['100755', 'blob', '5'.repeat(40), 'pre-push']], topHooks: [{ name: 'pre-push', file: true }], ...squash,
  });
  if (squashed !== undefined && squashed.edited === undefined) {
    squashed.edited = [...squashed.githooksStatus.matchAll(/^ M \.githooks\/(.+)$/gm)].map(([, name]) => name);
  }
  // The executable probe: whether the session user may execute a file, asked only of a pre-push by its absolute path.
  const executable = (path) => {
    calls.push(`executable ${path}`);
    if (squashed !== undefined && path === join(squashed.top, '.githooks', 'pre-push')) return squashed.prePushExecutable;
    if (squashed !== undefined && path === join(cwd, '.githooks', 'pre-push')) return true;
    throw new Error(`unexpected read: executable ${path}`);
  };
  // The hooks folder walk, asked of a .githooks folder by its absolute path; `cwd`'s own below the top is fetched main's.
  const mainExecutable = (name) => /** @type {SquashFixture} */ (squashed).mainHooks.some(([mode, , , listed]) => listed === name && mode === '100755');
  const listHooks = (folder) => {
    calls.push(`listHooks ${folder}`);
    if (squashed !== undefined && folder === join(squashed.top, '.githooks')) return squashed.topHooks.map((entry) => ({ executable: mainExecutable(entry.name), ...entry }));
    if (squashed !== undefined && folder === join(cwd, '.githooks')) return squashed.mainHooks.map(([, , , name]) => ({ name, file: true, executable: mainExecutable(name) }));
    throw new Error(`unexpected read: listHooks ${folder}`);
  };
  // The guard passes the directory a read runs in; one outside the session checkout is another checkout, on main.
  const git = (args, directory) => {
    const call = `git ${args.join(' ')}`;
    const elsewhere = directory !== undefined && directory !== cwd && !directory.startsWith(`${cwd}${sep}`);
    // The HEAD read is reported only through `pinnedReads`.
    if (call === 'git rev-parse HEAD') {
      pinnedReads?.push(call);
      return `${localHead}\n`;
    }
    calls.push(call);
    if ((pinnedReads || bound) && call === 'git rev-parse --show-toplevel') return `${gitTop ?? squashed?.top ?? cwd}\n`;
    if (pinnedReads && call === 'git rev-parse --show-object-format') return `${objectFormat}\n`;
    // Git hashes the raw bytes of each top hook file under --no-filters, in the order given: fetched main's oid unless
    // `edited` names it.
    if (squashed !== undefined && call.startsWith('git hash-object --no-filters -- ')) {
      const folder = `${join(squashed.top, '.githooks')}${sep}`;
      const paths = args.slice(3);
      if (paths.every((path) => path.startsWith(folder))) {
        return paths.map((path) => {
          const name = path.slice(folder.length).split(sep).join('/');
          const entry = squashed.mainHooks.find(([, , , listed]) => listed === name);
          if (entry === undefined) throw new Error(`unexpected read: ${call}`);
          return `${/** @type {string[]} */ (squashed.edited).includes(name) ? '6'.repeat(40) : entry[2]}\n`;
        }).join('');
      }
    }
    if (args[0] === 'hash-object' && args.includes('--no-filters')) {
      return args.slice(1).filter((arg) => arg !== '--no-filters' && arg !== '--').map((path) => `${blobHash(readFileSync(resolve(cwd, path)))}\n`).join('');
    }
    // Git exits 0 with no output where ANSWERED_COMMIT is an ancestor of HEAD, and 1 where it is not.
    if (answeredAncestor !== undefined && call === `git merge-base --is-ancestor ${ANSWERED_COMMIT} ${HEAD_COMMIT}`) {
      if (answeredAncestor) return '';
      throw Object.assign(new Error(`Command failed: ${call}`), { status: 1 });
    }
    if (squashed !== undefined) {
      if (call === 'git --no-replace-objects for-each-ref --format=%(refname) refs/ORIG_HEAD refs/tags/ORIG_HEAD refs/heads/ORIG_HEAD refs/remotes/ORIG_HEAD refs/remotes/ORIG_HEAD/HEAD') return squashed.origHeadRefs;
      if (call === 'git --no-replace-objects rev-parse --verify --quiet ORIG_HEAD^{commit}') {
        if (squashed.origHead === null) throw Object.assign(new Error(`Command failed: ${call}`), { status: 1 });
        return `${squashed.origHead}\n`;
      }
      if (call === CHECKED_SQUASH_READ) return `${[squashed.commit, ...squashed.parents].join(' ')}\n`;
      if (call === 'git --no-replace-objects rev-parse --verify --quiet refs/remotes/origin/main^{commit}') return `${settingOid}\n`;
      if (call === `git --no-replace-objects rev-parse HEAD^{tree} ${squashed.origHead}^{tree}`) return `${squashed.trees.join('\n')}\n`;
      if (call === `git --no-replace-objects merge-base --is-ancestor ${squashed.parents[0]} ${squashed.origHead}`) {
        if (squashed.ancestor) return '';
        throw Object.assign(new Error(`Command failed: ${call}`), { status: 1 });
      }
      // Git ends the value with one NUL under --null, and exits 1 with no output where the key is unset.
      if (call === 'git config --null --get core.hooksPath') {
        if (squashed.hooksPath === null) throw Object.assign(new Error(`Command failed: ${call}`), { status: 1 });
        return `${squashed.hooksPath}\0`;
      }
      if (call === 'git --no-replace-objects rev-parse HEAD:.githooks refs/remotes/origin/main:.githooks') return `${squashed.githooks.join('\n')}\n`;
      if (call === 'git rev-parse --show-toplevel') return `${squashed.top}\n`;
      // Git ends each entry `<mode> <type> <oid>\t<name>` with a NUL under -z.
      if (`git ${args.filter((arg) => arg !== '--full-tree').join(' ')}` === 'git --no-replace-objects ls-tree -r -z refs/remotes/origin/main:.githooks') {
        if (!args.includes('--full-tree') && cwd !== squashed.top) return '';
        return squashed.mainHooks.map(([mode, type, oid, name]) => `${mode} ${type} ${oid}\t${name}\0`).join('');
      }
      // As Git does: an assume-unchanged or skip-worktree entry, and a core.fsmonitor that reports no change, hide an edit
      // from status, and `-c core.fsmonitor=false` makes the status read ask the file system itself; `ls-files -v` tags
      // an entry `h` for assume-unchanged, `S` for skip-worktree and `H` otherwise.
      const status = call.replace('git -c core.fsmonitor=false status', 'git status');
      const hidden = squashed.indexTag !== 'H' || (squashed.fsmonitor && status === call);
      const statusOf = (text) => (hidden ? '' : text);
      if (status === 'git status --porcelain --untracked-files=all -- .githooks') return cwd === squashed.top ? statusOf(squashed.githooksStatus) : '';
      if (status === 'git status --porcelain --untracked-files=all -- :/.githooks') return env.GIT_LITERAL_PATHSPECS === '1' ? '' : statusOf(squashed.githooksStatus);
      if (status === `git status --porcelain --untracked-files=all -- ${join(squashed.top, '.githooks')}`) return statusOf(squashed.githooksStatus);
      if (call === `git ls-files -v -- ${join(squashed.top, '.githooks')}`) return `${squashed.indexTag} .githooks/pre-push\n`;
    }
    if (call === 'git symbolic-ref --quiet --short HEAD') return `${elsewhere ? 'main' : branch}\n`;
    // Git prints the remote branch a destination-less push goes to, and exits 128 where none is set.
    if (call === 'git rev-parse --abbrev-ref @{push}') {
      if (pushTarget === null) throw Object.assign(new Error(`Command failed: ${call}`), { status: 128 });
      return `${pushTarget}\n`;
    }
    if (call === 'git remote get-url --push --all origin') return pushUrls;
    if (call === 'git remote get-url origin') return `${ORIGIN_URL}\n`;
    // Git prints each value it holds, and exits 1 with no output where the key is unset.
    if (call === 'git config --get-all remote.origin.push') {
      if (typeof originPush === 'string') return originPush;
      throw Object.assign(new Error(originPush.message), { status: originPush.status });
    }
    // Any other read is the settings hold's, answered by `settingsReads`.
    return settingsReads.git(args);
  };
  const exec = (args) => {
    const call = `gh ${args.join(' ')}`;
    calls.push(call);
    if (call === `gh repo view --json id,nameWithOwner,defaultBranchRef -- ${ORIGIN_URL}`) return JSON.stringify({ id: ORIGIN_ID, nameWithOwner: 'acme/widgets', defaultBranchRef: { name: 'main' }, ...repository });
    if (call === 'gh repo view --json id') return JSON.stringify({ id: unscopedId });
    if (call === PR_VIEW) {
      return JSON.stringify({ state: 'OPEN', headRefName: 'job/7', baseRefName: 'main', headRepository: { id: ORIGIN_ID, name: 'widgets' }, isCrossRepository: false, headRefOid: HEAD_COMMIT, ...pullRequest });
    }
    if (call === `gh pr view ${pinnedNumber} --json body`) {
      if (pullBody instanceof Error) throw pullBody;
      return JSON.stringify({ body: pullBody });
    }
    // The commit status of a sha answers its reply in `statuses`, or no status for a sha it holds none for.
    const status = /^gh api repos\/acme\/widgets\/commits\/([0-9a-f]{40})\/status\?per_page=100$/.exec(call);
    if (status) return statuses?.[status[1]] ?? JSON.stringify({ sha: status[1], total_count: 0, statuses: [] });
    // The force-push read of the job's pull request: one own open pull request at the local head, whose history is `carryEvents`.
    if (isGraphql(call) && args.some((arg) => arg.includes('HeadRefForcePushedEvent'))) {
      return JSON.stringify({ data: { repository: { id: repository.id ?? ORIGIN_ID, pullRequests: { nodes: [{ number: carryNumber, url: `https://github.com/acme/widgets/pull/${carryNumber}`,
        baseRefName: 'main', headRefOid: localHead, isCrossRepository: false, timelineItems: { nodes: carryEvents } }] } } } });
    }
    if (isGraphql(call)) {
      if (pinnedReads) {
        const query = args[3]?.replace(/\s/g, '') ?? '';
        const variables = (number) => args.length === 10
          && args.slice(0, 3).join(' ') === 'api graphql -f'
          && args.slice(4).join(' ') === `-f owner=acme -f name=widgets -F number=${number}`;
        const selection = PINNED_PR_SELECTION.replace(/\s/g, '');
        if (pinnedPull !== undefined && variables(pinnedNumber) && query.replace(/^query=query[^{]*\{/, '').replace('baseRefOid', '') === `${selection}}`) {
          if (pinnedPull instanceof Error) throw pinnedPull;
          return JSON.stringify({ data: { repository: { id: repository.id ?? ORIGIN_ID, pullRequest: pinnedPull } } });
        }
        if (!variables(7) || !query.includes('issue(number:$number){')) throw new Error(`unexpected read: ${call}`);
      }
      if (graphqlError) throw new Error(graphqlError);
      return JSON.stringify({
        data: {
          viewer: { login: viewer },
          repository: {
            id: repositoryId,
            issue: {
              state: 'OPEN',
              title: 'Show the logo',
              lastEditedAt: null,
              labels: labelsOf(),
              ...issue,
              comments: { pageInfo: { hasNextPage: false }, nodes: comments },
            },
          },
        },
      });
    }
    return settingsReads.exec(args);
  };
  return { calls, cwd, preApproved: { start, tracker, boundCard, env, exec, git, executable, listHooks, platform, ...(bound === undefined ? {} : { bound }) } };
}

const judged = (command, fixture, options = {}) => {
  const run = preApprovedRun(fixture);
  const publication = { git: run.preApproved.git, exec: run.preApproved.exec };
  return { reason: blockReason(command, { ...inJob, cwd: run.cwd }, { preApproved: run.preApproved, publication, ...options }), calls: run.calls };
};

test('ANTI-REGRESSION: a project clone with an unset hooks path still publishes the pull request delivery forms on evidence', () => {
  // The hooks path is unset, so a publication that read it would refuse; pull request delivery never reads it.
  for (const command of [PUSH, READY, MERGE]) {
    assert.equal(judged(command, { squash: { hooksPath: null } }).reason, '', command);
  }
});

test("ANTI-REGRESSION: a resumed job session, bound to its card under an earlier run's start, publishes only that card", () => {
  // A continue runs under the start of the run that claimed its card, 2026-11-01, and the fixture's claim is at 11-04.
  // The binding is the card the continue's phase names; every read in the fixture names card 7, the card of job/7.
  const start = '2026-11-01T09:00:00Z';
  const BOUND = `${PRE_APPROVED}publishes only its bound card`;
  for (const command of DELIVERY) {
    assert.equal(judged(command, { start }).reason, '', `${command}, no binding`);
    assert.equal(judged(command, { start, boundCard: '7' }).reason, '', `${command}, bound to card 7`);
    // A binding that is any other card, or no card number as the guard reads one, refuses before any gh call.
    for (const boundCard of ['8', '', '07', 'job/7']) {
      const { reason, calls } = judged(command, { start, boundCard });
      assert.equal(reason, BOUND, `${command}, bound to ${JSON.stringify(boundCard)}`);
      assert.deepEqual(calls.filter(isGh), [], `${command}, bound to ${JSON.stringify(boundCard)}`);
    }
  }
});

// ── a Home job bound to its enrolled project ────────────────────────────────
// The expected outcomes come from card #88's criteria: a coordinated Home job carries its enrolled repository's id and
// its registered job checkout, so a mismatched origin or a substituted checkout is refused, and the job's own
// publication is unchanged. The git stand-in answers the top level with the session folder each case runs in.
const BOUND_ORIGIN = `${PRE_APPROVED}publishes only in its bound origin repository`;
const BOUND_CHECKOUT = `${PRE_APPROVED}publishes only from its registered job checkout`;
const BOUND_UNVERIFIED = `${PRE_APPROVED}could not verify its registered job checkout`;
const ONLY_WINDOWS = { skip: process.platform !== 'win32' && 'only Windows gives a folder an 8.3 short name' };

// new behaviour: the binding is the repository's id, so a same-named origin under another id is another project.
test("a coordinated job bound to its project's repository publishes only where its origin carries that repository id", () => {
  const actual = {};
  const expected = {};
  for (const command of [PUSH, READY]) {
    for (const [repositoryId, outcome] of [['R_other', BOUND_ORIGIN], [ORIGIN_ID, '']]) {
      actual[`${command}, bound to ${repositoryId}`] = judged(command, { bound: { repositoryId, worktree: () => CLEAR_SESSION } }).reason;
      expected[`${command}, bound to ${repositoryId}`] = outcome;
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: a foreign clone or the integration checkout of the same origin is not the job's registered checkout.
test('a coordinated job bound to its project publishes only from its registered job checkout', (t) => {
  const cleanup = (remove) => t.after(remove);
  const registered = sessionDirectory({ 'body.md': CLEAR }, cleanup);
  const foreign = sessionDirectory({ 'body.md': CLEAR }, cleanup);
  const integration = sessionDirectory({ 'body.md': CLEAR }, cleanup);
  const linked = join(integration, '.claude', 'worktrees', 'job-7');
  mkdirSync(linked, { recursive: true });
  const unreadable = () => {
    throw new Error('job worktree inventory is ambiguous');
  };
  const rows = /** @type {[string, string, () => string, string][]} */ ([
    ['the registered checkout', registered, () => registered, ''],
    ['a foreign clone', foreign, () => registered, BOUND_CHECKOUT],
    ['the integration checkout', integration, () => linked, BOUND_CHECKOUT],
    ['an unreadable registration', registered, unreadable, BOUND_UNVERIFIED],
  ]);
  const actual = {};
  const expected = {};
  for (const command of [PUSH, READY]) {
    for (const [label, cwd, worktree, outcome] of rows) {
      actual[`${command}, ${label}`] = judged(command, { cwd, bound: { repositoryId: ORIGIN_ID, worktree } }).reason;
      expected[`${command}, ${label}`] = outcome;
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: Git prints a checkout's long form, so a registration that names it by its 8.3 alias is the same checkout.
test("short name: a bound job's publication sees its registered checkout through its 8.3 alias and refuses a foreign checkout", ONLY_WINDOWS, (t) => {
  const cleanup = (remove) => t.after(remove);
  const registered = sessionDirectory({ 'body.md': CLEAR }, cleanup);
  const foreign = sessionDirectory({ 'body.md': CLEAR }, cleanup);
  const alias = shortAlias(t, registered);
  if (alias === undefined) return;
  const bound = { repositoryId: ORIGIN_ID, worktree: () => alias };
  assert.deepEqual({
    registered: judged(PUSH, { cwd: registered, bound }).reason,
    foreign: judged(PUSH, { cwd: foreign, bound }).reason,
  }, {
    registered: '',
    foreign: BOUND_CHECKOUT,
  });
});

// ── what a run or Herdr job publishes ───────────────────────────────────────
// The expected outcomes come from card #1201's publish rules and the owner's answers to it: a run or Herdr job
// publishes, readies and merges its own pull request in any ordinary shape, and the guard keeps only an --admin merge,
// a plain force, a forced refspec, work acting on another repository or checkout, a push of anything but its own
// branch to origin (main too for a Herdr job), and for a Herdr job the show-me-first marker and the reviewed head.

// The two Herdr marks, as pinnedDelivery takes them, and the main destination each one's push refusal adds.
const HERDR_MARKS = /** @type {[string, DeliveryMark, string][]} */ ([
  ['Codex Herdr', {}, ' or main as `git push --no-follow-tags origin <squash>^{object}:refs/heads/main`'],
  ['Claude Code coordinated', { verified: false, coordinated: true }, ' or main as `git push origin HEAD:main`'],
]);

// new behaviour: no shape, flag order, draft stage or chain holds an ordinary publish of the job's own pull request, each
// merge pinned with --match-head-commit to the head GitHub reports, as every merge is.
test('a run or Herdr job publishes, readies and merges its own pull request in any ordinary shape, chained commands included', () => {
  const pushes = [
    'git push origin job/7', 'git push origin HEAD', 'git push --set-upstream origin HEAD:job/7', 'git push origin job/7:refs/heads/job/7',
  ];
  const creates = ['gh pr create --title t --body b', 'gh pr create --fill'];
  const runRows = [
    ...pushes, ...creates, READY,
    `gh pr merge --squash --match-head-commit ${HEAD_COMMIT} 12`, `gh pr merge 12 --squash --delete-branch --match-head-commit ${HEAD_COMMIT}`,
    `gh pr merge --merge --match-head-commit ${HEAD_COMMIT} 12`, `gh pr merge --rebase --auto --match-head-commit ${HEAD_COMMIT} 12`,
    'git push origin job/7 && gh pr create --draft --title t --body b',
    `gh pr ready 12 && gh pr merge --squash --auto --match-head-commit ${HEAD_COMMIT} 12`,
  ];
  const pinned = `--match-head-commit ${HEAD_COMMIT}`;
  const herdrMerges = [
    `gh pr merge --squash ${pinned} 12`, `gh pr merge 12 ${pinned} --squash --delete-branch`, `gh pr merge --auto --squash ${pinned} 12`,
    `gh pr ready 12 && gh pr merge --squash ${pinned} 12`,
  ];
  const actual = {};
  const expected = {};
  for (const command of runRows) {
    actual[`run: ${command}`] = judged(command).reason;
    expected[`run: ${command}`] = '';
  }
  for (const [mark, options] of HERDR_MARKS) {
    for (const command of [...pushes, ...creates]) actual[`${mark}: ${command}`] = pinnedDelivery(command, {}, options).reason;
    actual[`${mark}: ${READY}`] = pinnedDelivery(READY, { pinnedPull: { ...PINNED_PULL, isDraft: true } }, options).reason;
    for (const command of herdrMerges) actual[`${mark}: ${command}`] = pinnedDelivery(command, { pinnedPull: PINNED_PULL }, options).reason;
    for (const command of [...pushes, ...creates, READY, ...herdrMerges]) expected[`${mark}: ${command}`] = '';
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: the owner cut the own-pull-request match, so a run job readies or merges any pull request in its own
// repository, whatever branch it comes from or goes into.
test('a run job may ready or merge another pull request in its own repository', () => {
  const others = {
    'from another job branch': { headRefName: 'job/8' },
    'into another base branch': { baseRefName: 'develop' },
    'from another job branch into another base branch': { headRefName: 'job/8', baseRefName: 'develop' },
  };
  const actual = {};
  for (const [label, pullRequest] of Object.entries(others)) {
    for (const command of [READY, `gh pr merge --squash --match-head-commit ${HEAD_COMMIT} 12`, MERGE]) actual[`${label}: ${command}`] = judged(command, { pullRequest }).reason;
  }
  assert.deepEqual(actual, Object.fromEntries(Object.keys(actual).map((key) => [key, ''])));
});

// existing behaviour: --admin merges past the required checks, so every session refuses it with one reason wherever
// the flag sits and however gh is written, and the same merge without it, pinned to the head GitHub reports as every
// merge is, or a mention of it as data, passes.
test('ANTI-REGRESSION: an --admin merge is refused in every session', () => {
  const admin = [
    'gh pr merge --admin 493',
    'gh pr merge 493 --admin',
    'gh pr merge --squash --admin --delete-branch 493',
    'gh -R o/r pr merge --admin 493',
    'GH_TOKEN=x gh pr merge --admin 493',
    '/usr/local/bin/gh pr merge --admin 493',
    'Gh pr merge --admin 493',
    'gh pr view 1 && gh pr merge --admin 1',
    'gh pr view 1\ngh pr merge --admin 1',
  ];
  const data = [
    'echo "gh pr merge --admin 493"',
    'cat <<EOF\ngh pr merge --admin 1\nEOF',
    "git commit -m 'gh pr merge --admin 1'",
  ];
  const actual = {};
  const expected = {};
  for (const command of admin) {
    actual[command] = blockReason(command);
    expected[command] = REASON_ADMIN;
    const without = command.replace(' --admin', ` --match-head-commit ${HEAD_COMMIT}`);
    actual[without] = blockReason(without, inJob, CLEAR_PUBLICATION);
    expected[without] = '';
  }
  for (const command of data) {
    actual[command] = blockReason(command);
    expected[command] = '';
  }
  actual['gh pr merge --admin=true 12'] = blockReason('gh pr merge --admin=true 12');
  expected['gh pr merge --admin=true 12'] = REASON_ADMIN;
  actual['run: --admin'] = judged('gh pr merge --squash --admin 12').reason;
  expected['run: --admin'] = REASON_ADMIN;
  actual['run: without it'] = judged(`gh pr merge --squash --match-head-commit ${HEAD_COMMIT} 12`).reason;
  expected['run: without it'] = '';
  for (const [mark, options] of HERDR_MARKS) {
    actual[`${mark}: --admin`] = pinnedDelivery(`${PINNED_MERGE} --admin`, { pinnedPull: PINNED_PULL }, options).reason;
    expected[`${mark}: --admin`] = REASON_ADMIN;
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: the unprompted merge forms make the --admin refusal a boundary (AGENTS.md guarantee 1), and the shell
// hands gh a quoted or escaped --admin as the flag itself, so each spelling is refused in a plain and a run session.
test('ANTI-REGRESSION: a quoted or escaped --admin merge is refused in every session', () => {
  const forms = [`gh pr merge --auto --squash --delete-branch --match-head-commit ${HEAD_COMMIT} 12`, `gh pr merge --squash --delete-branch --match-head-commit ${HEAD_COMMIT} 12`];
  const spellings = ['"--admin"', String.raw`\--admin`, '--ad""min'];
  const sessions = { plain: (command) => blockReason(command, inJob, CLEAR_PUBLICATION), run: (command) => judged(command).reason };
  const actual = {};
  const expected = {};
  for (const [session, judge] of Object.entries(sessions)) {
    for (const form of forms) {
      for (const spelling of spellings) {
        actual[`${session}: ${form} ${spelling}`] = judge(`${form} ${spelling}`);
        expected[`${session}: ${form} ${spelling}`] = REASON_ADMIN;
      }
      actual[`${session}: ${form}`] = judge(form);
      expected[`${session}: ${form}`] = '';
    }
  }
  assert.deepEqual(actual, expected);
});

// existing behaviour: a run or Herdr job publishes only in its own checkout and to its origin repository, judged at the
// directory a cd or -C in the chain moves it to, and a refusal never shows a remote's credentials.
test('ANTI-REGRESSION: a run or Herdr job acts only in its origin repository, a cd in the chain included', (t) => {
  const cleanup = (remove) => t.after(remove);
  const other = sessionDirectory({}, cleanup);
  const own = sessionDirectory({ 'body.md': CLEAR }, cleanup);
  mkdirSync(join(own, 'src'));
  // Refused with a run session reason, or any other reason whole, so a read the stand-in does not answer never passes.
  const verdict = (reason) => (reason.startsWith(PRE_APPROVED) && !reason.includes('unexpected read') ? 'refused' : reason);
  const runRows = {
    '-R on a merge': ['gh -R o/r pr merge --squash 12', {}],
    '--repo on a ready': ['gh --repo o/r pr ready 12', {}],
    'GH_REPO in the command': [`GH_REPO=x/y ${CREATE}`, {}],
    'GH_HOST in the command': ['GH_HOST=github.example.com gh pr merge --squash 12', {}],
    'GH_REPO in the environment': ['gh pr merge --squash 12', { env: { GH_REPO: 'x/y' } }],
    'GH_HOST in the environment': [PUSH, { env: { GH_HOST: 'github.example.com' } }],
    'gh acting on another repository': ['gh pr merge --squash 12', { unscopedId: 'R_kgDOother' }],
    'a cd into another checkout': [`cd ${other} && gh pr merge --squash 12`, {}],
    '-C into another checkout': [`git -C ${other} push origin job/7`, {}],
  };
  const actual = {};
  const expected = {};
  for (const [label, [command, fixture]] of Object.entries(runRows)) {
    actual[`run: ${label}`] = verdict(judged(command, fixture).reason);
    expected[`run: ${label}`] = 'refused';
  }
  for (const [mark, options] of HERDR_MARKS) {
    for (const [label, command] of [['-R on a merge', `gh -R o/r ${PINNED_MERGE.slice(3)}`], ['a cd into another checkout', `cd ${other} && ${PINNED_MERGE}`]]) {
      actual[`${mark}: ${label}`] = verdict(pinnedDelivery(command, { pinnedPull: PINNED_PULL }, options).reason);
      expected[`${mark}: ${label}`] = 'refused';
    }
  }
  for (const [label, command] of [['a cd within its own checkout', `cd src && gh pr merge --squash --match-head-commit ${HEAD_COMMIT} 12`], ['-C within its own checkout', 'git -C src push origin job/7']]) {
    actual[`run: ${label}`] = judged(command, { cwd: own }).reason;
    expected[`run: ${label}`] = '';
  }
  actual['run: a cd the guard cannot resolve'] = judged('cd - && gh pr merge --squash 12').reason;
  expected['run: a cd the guard cannot resolve'] = `${PRE_APPROVED}publishes only from one working directory the guard can resolve`;
  assert.deepEqual(actual, expected);
  const unsafeUrl = 'https://user:secret-token@github.com/o/r.git';
  const queryUrl = `${unsafeUrl}?token=query-secret`;
  for (const command of [PUSH, 'gh pr merge --squash 12']) {
    for (const pushUrls of [
      `${ORIGIN_URL}\nhttps://github.com/mirror/widgets.git\n`, 'https://github.com/mirror/widgets.git\n', `${unsafeUrl}\n`, `${queryUrl}\n`,
      `${ORIGIN_URL}\n${unsafeUrl}\n`, `${ORIGIN_URL}\n${queryUrl}\n`,
    ]) {
      const { reason } = judged(command, { pushUrls });
      for (const secret of ['user:', 'secret-token', 'query-secret']) {
        assert.ok(!reason.includes(secret), `${command}: remote credentials leaked in ${JSON.stringify(reason)}`);
      }
      assert.ok(reason.startsWith(PRE_APPROVED) && reason.includes('origin does not have exactly one push destination matching the repository it fetches from'), `${command}, ${JSON.stringify(pushUrls)}: ${JSON.stringify(reason)}`);
    }
  }
});

// new behaviour: `gh pr ready *` and the merge forms run unprompted, so "no merge into another repository" is a boundary
// (AGENTS.md guarantee 1): a ready or merge that a -R or --repo option, a GH_REPO or GH_HOST assignment or a pull
// request URL aims at another repository is refused in a plain and a run session, and a numbered one still passes.
test('ANTI-REGRESSION: a ready or merge aimed at another repository is refused in every session', () => {
  // Refused with any reason but an unanswered read, so a read the stand-in does not answer never counts as a refusal.
  const verdict = (reason) => (reason === '' ? 'admitted' : reason.includes('unexpected read') ? reason : 'refused');
  const READY_AT = 'gh pr ready';
  const MERGE_AT = `gh pr merge --auto --squash --delete-branch --match-head-commit ${HEAD_COMMIT}`;
  const aimed = [READY_AT, MERGE_AT].flatMap((form) => [
    `${form} -R other/repo 12`,
    `${form} --repo other/repo 12`,
    `GH_REPO=other/repo ${form} 12`,
    `GH_HOST=github.example.com ${form} 12`,
    `${form} https://github.com/other/repo/pull/3`,
  ]);
  const sessions = { plain: (command) => blockReason(command, inJob, CLEAR_PUBLICATION), run: (command) => judged(command).reason };
  const actual = {};
  const expected = {};
  for (const [session, judge] of Object.entries(sessions)) {
    for (const command of aimed) {
      actual[`${session}: ${command}`] = verdict(judge(command));
      expected[`${session}: ${command}`] = 'refused';
    }
  }
  for (const command of [`${READY_AT} 12`, `${MERGE_AT} 12`]) {
    actual[`plain: ${command}`] = verdict(blockReason(command, inJob, CLEAR_PUBLICATION));
    expected[`plain: ${command}`] = 'admitted';
  }
  assert.deepEqual(actual, expected);
});

// ── a home job's ready and merge in its project's repository ────────────────
// The expected outcomes come from card #1285's agreed design: from a home, a ready or undo names another repository with
// --repo github.com/<owner>/<name> only where a home job worktree has it as its origin, and a merge only pinned to such
// a worktree's HEAD; every other spelling, a bare <owner>/<name> included, keeps the other-repository refusal. The home is ROOT, and a stub stands in for the home job worktrees
// the guard reads, so each case says what the reader found.

// H1 and H2 are the HEADs of the two home job worktrees, and H3 is neither.
const H1 = 'c0ffee11'.repeat(5);
const H2 = 'c0ffee22'.repeat(5);
const H3 = 'c0ffee33'.repeat(5);
const HOME_JOBS = [
  { path: join(ROOT, 'worktrees', 'proj', 'job-7'), head: H1, branch: 'refs/heads/job/7', repository: 'Acme-Org/proj' },
  { path: join(ROOT, 'worktrees', 'thing', 'job-8'), head: H2, branch: 'refs/heads/job/8', repository: 'other/thing' },
];
const homeMerge = (pin, repository = 'github.com/acme-org/proj') => `gh pr merge --squash --delete-branch --match-head-commit ${pin} --repo ${repository} 12`;

// A plain home session's reason for `command`, given the home job worktrees `entries` and the environment `env`, and how
// many times the guard asked for those worktrees.
function homeJudged(command, entries = HOME_JOBS, env = {}) {
  let calls = 0;
  const homeJobs = () => {
    calls += 1;
    return entries;
  };
  const reason = blockReason(command, inRoot, { homeJobs, env, ...CLEAR_PUBLICATION });
  return { reason, calls };
}
// The substring `text` where the reason holds it, else the whole reason; an expected admission compares the reason whole.
const naming = (reason, text) => (text !== '' && reason.includes(text) ? text : reason);

// new behaviour: the owner's organisation-owned repository is named in another letter case than the worktree's origin.
// Every merge is pinned to the head GitHub reports, so the gh stand-in reports the pinned worktree HEAD H1.
test("ANTI-REGRESSION: a home merge pinned to a home job worktree's HEAD in its origin repository is admitted, for an organisation-owned repository", () => {
  const exec = (args) => {
    const reply = CLEAR_SETTINGS_READS.exec(args);
    return args[0] === 'pr' && args[1] === 'view' ? JSON.stringify({ ...JSON.parse(reply), headRefOid: H1 }) : reply;
  };
  const publication = { ...CLEAR_SETTINGS_READS, exec };
  assert.equal(blockReason(homeMerge(H1), inRoot, { homeJobs: () => HOME_JOBS, env: {}, publication }), '');
});

// new behaviour: card and pull request numbers repeat across projects, so the pin binds the merge to one worktree, and
// every other spelling is refused before the guard reads any worktree.
test('ANTI-REGRESSION: a home merge is refused for an unknown commit, another origin, a missing pin and the same number in another repository', () => {
  const actual = {};
  const expected = {};
  const refused = [
    ['an unknown commit', homeMerge(H3), 'home job worktree'],
    ["another worktree's HEAD, whose origin differs", homeMerge(H2), 'home job worktree'],
    ['a missing pin', 'gh pr merge --squash --delete-branch --repo github.com/acme-org/proj 12', 'match-head-commit'],
    ['the same number in another repository', homeMerge(H1, 'github.com/acme-org/other'), 'home job worktree'],
  ];
  for (const [label, command, text] of refused) {
    actual[label] = naming(homeJudged(command).reason, text);
    expected[label] = text;
  }
  const admitted = homeMerge(H1);
  const spellings = /** @type {[string, string, NodeJS.ProcessEnv][]} */ ([
    ['a bare owner/name', homeMerge(H1, 'acme-org/proj'), {}],
    ['another host', homeMerge(H1, 'gitlab.com/acme-org/proj'), {}],
    ['-R', admitted.replace('--repo ', '-R '), {}],
    ['--repo=', admitted.replace('--repo ', '--repo='), {}],
    ['--auto added', admitted.replace('gh pr merge ', 'gh pr merge --auto '), {}],
    ['a leading GH_REPO', `GH_REPO=acme-org/proj ${admitted}`, {}],
    ['an inherited GH_HOST', admitted, { GH_HOST: 'github.com' }],
    ['a URL target', admitted.replace(/ 12$/, ' https://github.com/acme-org/proj/pull/12'), {}],
  ]);
  for (const [label, command, env] of spellings) {
    actual[label] = homeJudged(command, HOME_JOBS, env);
    expected[label] = { reason: REASON_OTHER_REPOSITORY, calls: 0 };
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: marking ready is reversible, so a ready or undo needs only a home job worktree with that origin.
test('ANTI-REGRESSION: a home ready or undo is admitted only where a home job worktree has the named repository as its origin', () => {
  const actual = {};
  const expected = {};
  const rows = /** @type {[string, typeof HOME_JOBS, string][]} */ ([
    ['gh pr ready --repo github.com/acme-org/proj 12', HOME_JOBS, ''],
    ['gh pr ready --undo --repo github.com/acme-org/proj 12', HOME_JOBS, ''],
    ['gh pr ready --repo github.com/other/proj 12', HOME_JOBS, 'home job worktree'],
    ['gh pr ready --undo --repo github.com/other/proj 12', HOME_JOBS, 'home job worktree'],
    ['gh pr ready --repo github.com/acme-org/proj 12', [], 'home job worktree'],
    ['gh pr ready --undo --repo github.com/acme-org/proj 12', [], 'home job worktree'],
    ['gh pr ready --repo acme-org/proj 12', HOME_JOBS, REASON_OTHER_REPOSITORY],
    ['gh pr ready --undo --repo acme-org/proj 12', HOME_JOBS, REASON_OTHER_REPOSITORY],
    ['gh pr ready --repo gitlab.com/acme-org/proj 12', HOME_JOBS, REASON_OTHER_REPOSITORY],
    ['gh pr ready -R github.com/acme-org/proj 12', HOME_JOBS, REASON_OTHER_REPOSITORY],
    ['gh pr ready --undo -R github.com/acme-org/proj 12', HOME_JOBS, REASON_OTHER_REPOSITORY],
  ]);
  for (const [command, entries, text] of rows) {
    const label = `${command}, ${entries.length} home job worktrees`;
    actual[label] = naming(homeJudged(command, entries).reason, text);
    expected[label] = text;
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: a pre-approved or Herdr home session runs its publication checks in the matching home job worktree,
// against the named repository, so show-me-first still holds the merge and another origin refuses it; existing
// behaviour: --admin is refused first in every session.
test('ANTI-REGRESSION: a pre-approved home merge still meets publishCheck in its home job worktree, and --admin is still refused', (t) => {
  const worktree = sessionDirectory({ 'body.md': CLEAR }, (remove) => t.after(remove));
  const entry = { path: worktree, head: HEAD_COMMIT, branch: 'refs/heads/job/7', repository: 'acme/widgets' };
  const merge = `gh pr merge --squash --delete-branch --match-head-commit ${HEAD_COMMIT} --repo github.com/acme/widgets 12`;
  const home = { from: ROOT, options: { homeJobs: () => [entry], env: {} } };
  const sessions = /** @type {[string, DeliveryMark][]} */ ([['plain run', { verified: false }], ...HERDR_MARKS.map(([mark, options]) => [mark, options])]);
  const verdict = (reason) => {
    if (reason === '') return 'admitted';
    const held = /wait reason holds for HEAD: (.+)$/.exec(reason)?.[1];
    return held === undefined ? reason : `held: ${held}`;
  };
  const named = 'publishes only in the named repository';
  const actual = {};
  const expected = {};
  for (const [mark, options] of sessions) {
    const fixture = { cwd: worktree, pinnedPull: PINNED_PULL };
    actual[`${mark}, show-me-first`] = verdict(pinnedDelivery(merge, { ...fixture, issue: { labels: labelsOf('enhancement', 'show-me-first') } }, options, home).reason);
    expected[`${mark}, show-me-first`] = 'held: show-me-first';
    const other = pinnedDelivery(merge, { ...fixture, issue: { labels: labelsOf('enhancement') } }, options, home);
    actual[`${mark}, another label only`] = { verdict: verdict(other.reason), folders: [...new Set(other.folders)] };
    expected[`${mark}, another label only`] = { verdict: 'admitted', folders: [worktree] };
    actual[`${mark}, origin acme/other`] = naming(pinnedDelivery(merge, { ...fixture, repository: { nameWithOwner: 'acme/other' } }, options, home).reason, named);
    expected[`${mark}, origin acme/other`] = named;
    actual[`${mark}, --admin`] = pinnedDelivery(`${merge} --admin`, fixture, options, home).reason;
    expected[`${mark}, --admin`] = REASON_ADMIN;
  }
  actual['plain, --admin'] = homeJudged(`${merge} --admin`, [entry]).reason;
  expected['plain, --admin'] = REASON_ADMIN;
  assert.deepEqual(actual, expected);
});

// new behaviour: a Home job keeps its saved write-up in the Home worklog, outside the product worktree, so its coordinated
// merge reads it there, and a write-up left in the product worktree does not count.
test("ANTI-REGRESSION: a Home job's merge reads its saved write-up from the Home worklog, and one left in the product worktree does not count", (t) => {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'home-write-up-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (cwd, ...args) => {
    const result = childProcess.spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd, encoding: 'utf8', env: environment });
    assert.equal(result.status, 0, result.stderr);
  };
  // A Home whose fetched main lists the coordinated clone of acme/widgets at projects/widgets, and card 7's job worktree of
  // the clone at the Home's worktrees/widgets/job-7.
  const home = join(base, 'home');
  git(base, 'init', '-q', '-b', 'main', home);
  git(home, 'commit', '-q', '--allow-empty', '-m', 'home');
  git(home, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const clone = join(home, 'projects', 'widgets');
  git(base, 'init', '-q', '-b', 'main', clone);
  git(clone, 'commit', '-q', '--allow-empty', '-m', 'clone');
  mkdirSync(join(home, '.agents'));
  writeFileSync(join(home, '.agents', 'home-projects.json'), JSON.stringify({ projects: [{ name: 'widgets', path: clone,
    repository: 'acme/widgets', repositoryId: ORIGIN_ID, board: { tracker: 'github', owner: 'acme', project: 7 }, coordinated: true }] }));
  const worktree = join(home, 'worktrees', 'widgets', 'job-7');
  mkdirSync(dirname(worktree), { recursive: true });
  git(clone, 'worktree', 'add', '-q', '-b', 'job/7', worktree);
  const entry = { path: worktree, head: HEAD_COMMIT, branch: 'refs/heads/job/7', repository: 'acme/widgets' };
  const merge = `gh pr merge --squash --delete-branch --match-head-commit ${HEAD_COMMIT} --repo github.com/acme/widgets 12`;
  const delivered = () => pinnedDelivery(merge, { cwd: worktree, pinnedPull: PINNED_PULL, issue: { labels: labelsOf('enhancement') } },
    { verified: false, coordinated: true }, { from: home, options: { homeJobs: () => [entry], env: {} } }).reason;
  // The clear write-up saved at `folder`, the Home worklog's or the product worktree's own.
  const saved = (folder) => {
    rmSync(join(home, '.claude'), { recursive: true, force: true });
    rmSync(join(worktree, '.claude'), { recursive: true, force: true });
    mkdirSync(join(folder, `job_7-review-${HEAD_COMMIT}`), { recursive: true });
    writeFileSync(join(folder, `job_7-review-${HEAD_COMMIT}`, 'body.md'), CLEAR);
  };
  const unread = 'holds no readable saved write-up';
  const actual = {};
  saved(join(home, '.claude', 'worklog', 'widgets'));
  actual['in the Home worklog'] = delivered();
  saved(join(worktree, '.claude', 'worklog'));
  actual['in the product worktree only'] = naming(delivered(), unread);
  assert.deepEqual(actual, { 'in the Home worklog': '', 'in the product worktree only': unread });
});

// new behaviour: the environment-name refusal reads the command as the shell runs it, so a quoted title, a commit
// message or a heredoc body that names GH_REPO, GH_HOST, GIT_DIR or GIT_WORK_TREE is prose and passes, while an
// unquoted assignment still points gh away from origin and is refused.
test("a run job's prose naming GH_REPO, GH_HOST, GIT_DIR or GIT_WORK_TREE passes, and an assignment still refuses", () => {
  const verdict = (reason) => (reason === '' ? 'admitted' : reason.startsWith(PRE_APPROVED) && !reason.includes('unexpected read') ? 'refused' : reason);
  const rows = [
    ['gh pr create --title "Read GH_REPO first" --body b', 'admitted'],
    ['git commit -m "Set GIT_DIR and GIT_WORK_TREE nowhere" && git push origin job/7', 'admitted'],
    ["gh pr create --title t --body-file - <<'EOF'\nGH_HOST stays unset\nEOF", 'admitted'],
    ['GH_REPO=x gh pr merge --auto --squash --delete-branch 12', 'refused'],
  ];
  const actual = {};
  const expected = {};
  for (const [command, outcome] of rows) {
    actual[command] = verdict(judged(command).reason);
    expected[command] = outcome;
  }
  assert.deepEqual(actual, expected);
});

// existing behaviour, but for the destination-less push, which is new: a run or Herdr job pushes only its own branch to
// origin, so another branch, main for a run job, another remote, and a push of every branch, a mirror, a delete or a
// prune are refused naming the destinations it may push, and so is a destination-less push unless its push target is
// its own branch on origin. remote.origin.push set refuses as before. New behaviour: an empty-source refspec, which
// deletes its own branch, and --tags or --follow-tags, which publish tags, are refused the same way.
test('ANTI-REGRESSION: a run or Herdr job pushes only its own branch to origin', () => {
  const elsewhere = [
    'git push origin job/8', 'git push origin HEAD:job/8', 'git push upstream job/7', 'git push --all origin',
    'git push --mirror origin', 'git push --delete origin job/7', 'git push -d origin job/7', 'git push --prune origin job/7',
    'git push origin :job/7', 'git push origin :refs/heads/job/7', 'git push --tags origin job/7', 'git push --follow-tags origin job/7',
  ];
  const own = ['git push origin job/7', 'git push origin HEAD', 'git push origin refs/heads/job/7', 'git push origin HEAD:refs/heads/job/7', PUSH];
  const actual = {};
  const expected = {};
  for (const command of [...elsewhere, 'git push origin main', 'git push origin HEAD:main']) {
    actual[`run: ${command}`] = judged(command).reason;
    expected[`run: ${command}`] = OWN_BRANCH;
  }
  for (const command of own) {
    actual[`run: ${command}`] = judged(command).reason;
    expected[`run: ${command}`] = '';
  }
  for (const command of ['git push', 'git push origin']) {
    for (const [target, outcome] of /** @type {[string | null, string][]} */ ([['origin/job/7', ''], [null, OWN_BRANCH], ['origin/main', OWN_BRANCH]])) {
      actual[`run: ${command}, pushing to ${target}`] = judged(command, { pushTarget: target }).reason;
      expected[`run: ${command}, pushing to ${target}`] = outcome;
    }
  }
  for (const [mark, options, mainForm] of HERDR_MARKS) {
    for (const command of elsewhere) {
      actual[`${mark}: ${command}`] = pinnedDelivery(command, {}, options).reason;
      expected[`${mark}: ${command}`] = `${OWN_BRANCH}${mainForm}`;
    }
    for (const command of own) {
      actual[`${mark}: ${command}`] = pinnedDelivery(command, {}, options).reason;
      expected[`${mark}: ${command}`] = '';
    }
  }
  assert.deepEqual(actual, expected);
  const set = judged(PUSH, { originPush: 'refs/heads/job/7:refs/heads/main\n' });
  assert.equal(set.reason, `${PRE_APPROVED}pushes nothing while remote.origin.push is set, since it can send the push to another branch: refs/heads/job/7:refs/heads/main`);
  const unreadable = judged(PUSH, { originPush: { status: 128, message: 'fatal: bad config line 3' } });
  assert.equal(unreadable.reason, `${PRE_APPROVED}publishes nothing: fatal: bad config line 3`);
});

// existing behaviour: a lease push of its own branch passes, and a plain force or a forced refspec, which can drop
// commits someone else pushed, is refused in a run or Herdr job.
test('ANTI-REGRESSION: a run or Herdr job pushes its own branch with a lease, and refuses a plain force or a forced refspec', () => {
  const rows = [
    ['git push --force-with-lease origin job/7', ''],
    ['git push --force origin job/7', REASON_PUSH_FORCE],
    ['git push -f origin job/7', REASON_PUSH_FORCE],
    ['git push origin +job/7', FORCED_REFSPEC],
    ['git push origin +HEAD:job/7', FORCED_REFSPEC],
  ];
  const actual = {};
  const expected = {};
  for (const [command, outcome] of rows) {
    actual[`run: ${command}`] = judged(command).reason;
    expected[`run: ${command}`] = outcome;
  }
  actual['run: a lease push of another branch'] = judged('git push --force-with-lease origin job/8').reason;
  expected['run: a lease push of another branch'] = OWN_BRANCH;
  for (const [mark, options, mainForm] of HERDR_MARKS) {
    for (const [command, outcome] of rows) {
      actual[`${mark}: ${command}`] = pinnedDelivery(command, {}, options).reason;
      expected[`${mark}: ${command}`] = outcome;
    }
    actual[`${mark}: a lease push of another branch`] = pinnedDelivery('git push --force-with-lease origin job/8', {}, options).reason;
    expected[`${mark}: a lease push of another branch`] = `${OWN_BRANCH}${mainForm}`;
  }
  assert.deepEqual(actual, expected);
});

// existing behaviour: the owner's show-me-first label holds a run or Herdr job's ready and merge, unmarked or under
// either mark, in any letter case; a card whose labels cannot all be read publishes nothing; taking the pull request back to draft stays
// open. The expected outcomes come from card #757's first acceptance criterion and the owner's answer to card #1201
// that keeps the marker.
test('ANTI-REGRESSION: a run or Herdr job marks ready and merges nothing while its card carries show-me-first', () => {
  const sessions = /** @type {[string, DeliveryMark, string][]} */ ([['plain run', { verified: false }, ''], ...HERDR_MARKS]);
  const verdict = (reason) => {
    if (reason === '') return 'admitted';
    const held = /wait reason holds for HEAD: (.+)$/.exec(reason)?.[1];
    return held === undefined ? reason : `held: ${held}`;
  };
  const commands = /** @type {[string, PreApprovedFixture][]} */ ([
    [READY, { pinnedPull: { ...PINNED_PULL, isDraft: true } }],
    [PINNED_MERGE, { pinnedPull: PINNED_PULL }],
  ]);
  const cards = [
    ['a card carrying show-me-first', labelsOf('enhancement', 'show-me-first'), 'held: show-me-first'],
    ['a card carrying Show-Me-First', labelsOf('enhancement', 'Show-Me-First'), 'held: show-me-first'],
    ['a card carrying another label only', labelsOf('enhancement'), 'admitted'],
  ];
  const actual = {};
  const expected = {};
  for (const [mark, options] of sessions) {
    for (const [command, fixture] of commands) {
      for (const [label, labels, outcome] of cards) {
        actual[`${mark}, ${label}: ${command}`] = verdict(pinnedDelivery(command, { ...fixture, issue: { labels } }, options).reason);
        expected[`${mark}, ${label}: ${command}`] = outcome;
      }
    }
    for (const command of ['gh pr ready 12 --undo', 'gh pr ready --undo 12']) {
      actual[`${mark}, a card carrying show-me-first: ${command}`] = verdict(pinnedDelivery(command, { issue: { labels: labelsOf('show-me-first') } }, options).reason);
      expected[`${mark}, a card carrying show-me-first: ${command}`] = 'admitted';
    }
  }
  assert.deepEqual(actual, expected);
  const unreadable = {
    'labels absent': { labels: undefined },
    'labels not an array': { labels: { pageInfo: { hasNextPage: false }, nodes: 'show-me-first' } },
    'a label name that is not text': { labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: 7 }] } },
    'a second page of labels': { labels: { pageInfo: { hasNextPage: true }, nodes: [{ name: 'enhancement' }] } },
  };
  for (const [mark, options] of sessions) {
    for (const [label, issue] of Object.entries(unreadable)) {
      for (const [command, fixture] of commands) {
        const { reason } = pinnedDelivery(command, { ...fixture, issue }, options);
        assert.ok(reason.startsWith(PRE_APPROVED) && reason.includes('publishes nothing: '), `${mark}, ${label}, ${command}: ${JSON.stringify(reason)}`);
      }
    }
  }
});

// new behaviour: card #541. Under either Herdr mark, a ready of the draft and the pinned merge refuse a pull request,
// read from the pinned snapshot, that is closed, on a base other than main, from a branch other than job/7, or whose
// head repository is not origin (another id, or none), or that carries an auto-merge request or a merge-queue entry,
// after every existing check; the unchanged pull request is admitted. Oracle: the plan's fixed refusal sentences and
// merge-on-evidence.md's requirement of an open pull request from job/<card> into main with an empty merge queue and
// auto-merge off.
test('ANTI-REGRESSION: a Herdr ready or merge refuses a pinned pull request that is not open from job/<card> of origin into main or carries an auto-merge request or merge-queue entry', () => {
  const QUEUED = `${PRE_APPROVED}acts only on a pull request with no auto-merge request or merge-queue entry: #12 has one; disable it first`;
  const FOREIGN = `${PRE_APPROVED}acts only on an open pull request from job/7 of origin into main: #12 is not one`;
  const rows = /** @type {[string, object, string][]} */ ([
    ['the unchanged pull request', {}, ''],
    ['an auto-merge request', { autoMergeRequest: { enabledAt: '2026-11-04T12:00:00Z' } }, QUEUED],
    ['a merge-queue entry', { isInMergeQueue: true }, QUEUED],
    ['a closed pull request', { state: 'CLOSED' }, FOREIGN],
    ['a base other than main', { baseRefName: 'release' }, FOREIGN],
    ['another job branch', { headRefName: 'job/8' }, FOREIGN],
    ['a cross-repository pull request', { isCrossRepository: true }, FOREIGN],
    ['a head repository other than origin', { headRepository: { id: 'R_other' } }, FOREIGN],
    ['no head repository', { headRepository: null }, FOREIGN],
  ]);
  const actual = {};
  const expected = {};
  for (const [mark, options] of HERDR_MARKS) {
    for (const [row, change, outcome] of rows) {
      const pull = { ...PINNED_PULL, ...change };
      const commands = /** @type {[string, PreApprovedFixture][]} */ ([[READY, { pinnedPull: { ...pull, isDraft: true } }], [PINNED_MERGE, { pinnedPull: pull }]]);
      for (const [command, fixture] of commands) {
        actual[`${mark}, ${row}: ${command}`] = pinnedDelivery(command, fixture, options).reason;
        expected[`${mark}, ${row}: ${command}`] = outcome;
      }
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: `--undo` takes a pull request back to draft only on `gh pr ready`; on a merge it is `-b`'s value or
// an unknown flag and bypasses nothing, so the merge meets the show-me-first hold in a run session and the pin in a
// Herdr job, while a ready taken back to draft still passes on a marked card.
test('ANTI-REGRESSION: --undo excuses only a ready', () => {
  const MERGE_UNDO = 'gh pr merge --auto --squash --delete-branch 12 -b --undo';
  const marked = { issue: { labels: labelsOf('show-me-first') } };
  const actual = {};
  const expected = {};
  actual[`run, a card carrying show-me-first: ${MERGE_UNDO}`] = judged(MERGE_UNDO, marked).reason;
  expected[`run, a card carrying show-me-first: ${MERGE_UNDO}`] = `${PRE_APPROVED}merges nothing while a wait reason holds for HEAD: show-me-first`;
  for (const [mark, options] of HERDR_MARKS) {
    actual[`${mark}: ${MERGE_UNDO}`] = pinnedDelivery(MERGE_UNDO, {}, options).reason;
    expected[`${mark}: ${MERGE_UNDO}`] = `${PRE_APPROVED}merges only with \`--match-head-commit <full head>\` and the pull request number, so GitHub merges the checked head`;
  }
  actual['run, a card carrying show-me-first: gh pr ready 12 --undo'] = judged('gh pr ready 12 --undo', marked).reason;
  expected['run, a card carrying show-me-first: gh pr ready 12 --undo'] = '';
  assert.deepEqual(actual, expected);
});

test('ANTI-REGRESSION: advance approval origin lookup errors keep remote credentials out of diagnostics', (t) => {
  const here = { cwd: process.cwd(), isRootCheckout: () => false, platform: process.platform };
  const BIN = 'C:\\fabraik-absent\\bin';
  const unsafeUrl = 'https://user:secret-token@github.com/o/r.git?token=query-secret';
  const expected = [
    [`${BIN}\\git.exe`, ['symbolic-ref', '--quiet', '--short', 'HEAD']],
    [`${BIN}\\git.exe`, ['remote', 'get-url', '--push', '--all', 'origin']],
    [`${BIN}\\git.exe`, ['remote', 'get-url', 'origin']],
    [`${BIN}\\gh.exe`, ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', unsafeUrl]],
  ];
  const sentinel = 'FH_PRIVATE_PROVIDER_METADATA_577';
  const credential = 'https://fixture-user:fixture-password@fixture.invalid/private-577';
  const malformedMetadata = JSON.stringify({ id: '', nameWithOwner: 'acme/widgets',
    defaultBranchRef: { name: 'main' }, private: sentinel, privateUrl: credential });
  const calls = [];
  let responseMode = 'lookup-error';
  const originalExecFileSync = childProcess.execFileSync;
  const wrapped = t.mock.method(childProcess, 'execFileSync', (file, args, options) => {
    calls.push([file, args]);
    const index = expected.findIndex(([command, argv]) => file === command && JSON.stringify(args) === JSON.stringify(argv));
    if (index === 0) return 'job/7\n';
    if (index === 1 || index === 2) return `${unsafeUrl}\n`;
    if (index === 3) {
      if (responseMode === 'invalid-metadata') return malformedMetadata;
      if (responseMode === 'invalid-json') return `{invalid JSON: ${unsafeUrl}`;
      throw Object.assign(new Error(`GitHub lookup failed for ${unsafeUrl}`), { stderr: `cannot access ${unsafeUrl}\n`, status: 1 });
    }
    return originalExecFileSync(file, args, options);
  });
  try {
    syncBuiltinESMExports();
    for (const mode of ['lookup-error', 'invalid-json', 'invalid-metadata']) {
      responseMode = mode;
      calls.length = 0;
      const reason = blockReason(PUSH, here, { preApproved: {
        start: RUN_START,
        tracker: 'github',
        env: { PATH: BIN },
        platform: 'win32',
        exists: (candidate) => candidate === `${BIN}\\git.exe` || candidate === `${BIN}\\gh.exe`,
      } });
      assert.deepEqual(calls, expected, 'the matching origin must reach only the origin-bound GitHub lookup');
      for (const secret of ['user:', 'secret-token', 'query-secret', unsafeUrl]) {
        assert.ok(!reason.includes(secret), `remote credentials leaked in ${JSON.stringify(reason)}`);
      }
      if (responseMode === 'invalid-metadata') {
        assert.equal(reason, `${PRE_APPROVED}publishes nothing: unreadable origin repository: GitHub CLI returned invalid repository metadata`);
        for (const secret of [malformedMetadata, sentinel, credential, 'fixture-user', 'fixture-password']) {
          assert.ok(!reason.includes(secret), `private provider metadata leaked in ${JSON.stringify(reason)}`);
        }
      } else if (responseMode === 'invalid-json') {
        assert.equal(reason, `${PRE_APPROVED}publishes nothing: unreadable origin repository: GitHub CLI returned invalid JSON`);
      } else {
        assert.equal(reason, `${PRE_APPROVED}publishes nothing: unreadable origin repository: the GitHub CLI lookup failed; check that gh is installed on PATH and can access the repository`);
      }
    }
  } finally {
    wrapped.mock.restore();
    syncBuiltinESMExports();
  }
});

test('ANTI-REGRESSION: on Windows the advance approval reads run git.exe and gh.exe only from absolute PATH entries', (t) => {
  // No runner is injected for the executable under test, so the default one is built from the lookup.
  // A spawn names the file it was given in its own error, which is how a reason shows the path used.
  const here = { cwd: process.cwd(), isRootCheckout: () => false, platform: process.platform };
  const BIN = 'C:\\fabraik-absent\\bin';
  const onWindows = /** @type {(PATH: string, exists: (candidate: string) => boolean, runners?: object) => import('./unsafe-git.mjs').PreApprovedRun} */ ((PATH, exists, runners = {}) => ({ start: RUN_START, tracker: 'github', env: { PATH }, platform: 'win32', exists, ...runners }));
  const { git } = preApprovedRun().preApproved;
  const relativeGit = blockReason(PUSH, here, { preApproved: onWindows('tools\\bin', () => true) });
  assert.ok(relativeGit.startsWith(PRE_APPROVED) && relativeGit.includes('git.exe') && !relativeGit.includes('tools\\bin'), JSON.stringify(relativeGit));
  const relativeCalls = [];
  const relativeLookup = t.mock.method(childProcess, 'execFileSync', (file, args) => {
    relativeCalls.push([file, args]);
    throw new Error('relative executable must not run');
  });
  try {
    syncBuiltinESMExports();
    const relativeGh = blockReason(CREATE, here, { preApproved: onWindows('tools\\bin', () => true, { git }) });
    assert.deepEqual(relativeCalls, [], 'a relative gh.exe lookup must never execute a child');
    assert.equal(relativeGh, `${PRE_APPROVED}publishes nothing: found no gh.exe in an absolute PATH entry`);
    assert.ok(relativeGh.startsWith(PRE_APPROVED) && !relativeGh.includes('tools\\bin'), JSON.stringify(relativeGh));
  } finally {
    relativeLookup.mock.restore();
    syncBuiltinESMExports();
  }
  const exists = (candidate) => candidate === `${BIN}\\git.exe` || candidate === `${BIN}\\gh.exe`;
  const absoluteGit = blockReason(PUSH, here, { preApproved: onWindows(`tools\\bin;${BIN}`, exists) });
  assert.ok(absoluteGit.startsWith(PRE_APPROVED) && absoluteGit.includes(`${BIN}\\git.exe`), JSON.stringify(absoluteGit));
  const originLookup = ['repo', 'view', '--json', 'id,nameWithOwner,defaultBranchRef', '--', ORIGIN_URL];
  const absoluteCalls = [];
  const originalExecFileSync = childProcess.execFileSync;
  const absoluteLookup = t.mock.method(childProcess, 'execFileSync', (file, args, options) => {
    absoluteCalls.push([file, args]);
    if (file === `${BIN}\\gh.exe` && JSON.stringify(args) === JSON.stringify(originLookup)) {
      return JSON.stringify({ id: ORIGIN_ID, nameWithOwner: 'acme/widgets', defaultBranchRef: { name: 'main' } });
    }
    return originalExecFileSync(file, args, options);
  });
  try {
    syncBuiltinESMExports();
    const absoluteGh = blockReason(CREATE, here, { preApproved: onWindows(`tools\\bin;${BIN}`, exists, { git }) });
    assert.deepEqual(absoluteCalls, [
      [`${BIN}\\gh.exe`, originLookup],
      [`${BIN}\\gh.exe`, ['repo', 'view', '--json', 'id']],
    ]);
    assert.ok(absoluteGh.startsWith(PRE_APPROVED) && absoluteGh.includes(`${BIN}\\gh.exe`), JSON.stringify(absoluteGh));
  } finally {
    absoluteLookup.mock.restore();
    syncBuiltinESMExports();
  }
  // The branch read needs only git, so with gh.exe absent a push off main is refused for the branch, not for gh.exe.
  const { git: gitOnMain } = preApprovedRun({ branch: 'main' }).preApproved;
  const gitOnly = (candidate) => candidate === `${BIN}\\git.exe`;
  const offBranch = blockReason(PUSH, here, { preApproved: onWindows(BIN, gitOnly, { git: gitOnMain }) });
  assert.ok(
    offBranch.startsWith(PRE_APPROVED) && offBranch.includes('publishes only from a job branch, and HEAD is "main"') && !offBranch.includes('gh.exe'),
    JSON.stringify(offBranch),
  );
});

// ── owner answers ───────────────────────────────────────────────────────────
// A Herdr job reads no owner answer as approval: an answer on the card or in the legacy local note leaves a marked card
// held. Every identity is blobHash's, so each record is one the old fix path admitted.

// The identity of a saved card: the blob hash of its body.md, then of each screenshot in numeric order, comma-joined.
const identityOf = (...texts) => texts.map(blobHash).join(',');
const ownerAnswer = (head, identity, words) => `Owner answer: job/7 at ${head} ${identity}: ${words}`;

// ── a coordinated job's direct push ─────────────────────────────────────────
// The expected outcomes come from card #935's acceptance criteria, deliver.md's squash (`git reset --soft <origin-main>`,
// then `git commit`, which leaves the shown version in ORIG_HEAD) and the fifth and tenth entries of the approved guard
// loosenings: a job a coordinator started pushes main as `git push origin HEAD:main` only where HEAD is
// one commit on fetched main whose tree is the shown version's and whose parent is an ancestor of it, read with
// replacement refs disabled and with no ref named ORIG_HEAD; core.hooksPath is .githooks and HEAD's .githooks is
// fetched main's and unchanged, so the pre-push gate on the remote's main judges it; the saved write-up at that version
// holds no wait reason; and every other push check holds. A session no coordinator started never pushes main.

test('ANTI-REGRESSION: a coordinated job pushes main only as the squash of the version it shows, and no other run session pushes main', (t) => {
  const cleanup = (remove) => t.after(remove);
  const DIRECT = 'git push origin HEAD:main';
  // A write-up whose only hold is the card's show-me-first label.
  const DOCUMENT = edit(CLEAR, 'tier=code', 'tier=document');
  const held = { cwd: sessionDirectory({ 'body.md': DOCUMENT }, cleanup), squash: {}, issue: { labels: labelsOf('show-me-first') } };
  const reasonFor = (command, fixture, coordinated) => {
    const run = preApprovedRun(fixture);
    return blockReason(command, { ...inJob, cwd: run.cwd }, { preApproved: { ...run.preApproved, coordinated } });
  };
  // Admitted, or refused by kind and, given `cause`, naming it; any other reason whole, so a read the stand-in does not
  // answer never passes as a refusal.
  const verdict = (reason, cause) => {
    if (reason === '') return 'admitted';
    if (reason.includes('unexpected read')) return reason;
    const kinds = [
      ['own branch', reason === OWN_BRANCH],
      ['own branch or main', reason.startsWith(OWN_BRANCH) && reason.endsWith('or main as `git push origin HEAD:main`')],
      ['not the squash', reason.startsWith(`${PRE_APPROVED}pushes main only as the one commit deliver.md squashes from the version it showed: `)],
      ['not under the gate', reason.startsWith(`${PRE_APPROVED}pushes main only where the pre-push hook on the remote's main judges it: `)],
      ['held', reason.startsWith(`${PRE_APPROVED}pushes nothing to main while a wait reason holds for ${HEAD_COMMIT}: show-me-first`)],
      ['publishes nothing', reason.startsWith(`${PRE_APPROVED}publishes nothing: `)],
      ['forced', reason === REASON_PUSH_FORCE],
    ];
    const kind = kinds.find(([, matches]) => matches)?.[0];
    if (kind === undefined || cause === undefined) return kind ?? reason;
    return cause.test(reason) ? `${kind} naming ${cause.source}` : reason;
  };
  const squash = (fields) => ({ squash: fields });
  // The session's shell in `src` below the worktree top, with a clear write-up readable from there too.
  const fromSource = (fields) => {
    const top = sessionDirectory({ 'body.md': CLEAR }, cleanup);
    mkdirSync(join(top, 'src', REVIEW_FOLDER), { recursive: true });
    writeFileSync(join(top, 'src', REVIEW_FOLDER, 'body.md'), CLEAR);
    return { cwd: join(top, 'src'), squash: { top, ...fields } };
  };
  // [label, command, fixture, coordinated, expected verdict, cause]
  const rows = [
    ['1 a clear write-up at the shown version, well-formed squash', DIRECT, squash({}), true, 'admitted'],
    ['2 the same, from a session no coordinator started', DIRECT, squash({}), false, 'own branch'],
    ['3 a held write-up', DIRECT, held, true, 'held'],
    ['6 trees that differ', DIRECT, squash({ trees: ['d'.repeat(40), 'e'.repeat(40)] }), true, 'not the squash'],
    ['7 HEAD with two parents', DIRECT, squash({ parents: ['a'.repeat(40), ANSWERED_COMMIT] }), true, 'not the squash'],
    ['8 a parent that is an ancestor of the shown version but not fetched main', DIRECT, squash({ parents: ['b'.repeat(40)] }), true, 'not the squash'],
    ['9 fetched main as parent, not an ancestor of the shown version', DIRECT, squash({ ancestor: false }), true, 'not the squash'],
    ['10 no ORIG_HEAD', DIRECT, squash({ origHead: null }), true, 'not the squash', /ORIG_HEAD/],
    ['11 no write-up at the shown version', DIRECT, { cwd: sessionDirectory({}, cleanup), squash: {} }, true, 'publishes nothing', /holds no readable saved write-up/],
    ['13 main by name', 'git push origin main', {}, true, 'own branch or main'],
    ['13 main forced', 'git push --force origin HEAD:main', {}, true, 'forced'],
    ['14 its own branch', PUSH, {}, true, 'admitted'],
    ['15 core.hooksPath unset', DIRECT, squash({ hooksPath: null }), true, 'not under the gate', /core\.hooksPath is not \.githooks/],
    ['16 core.hooksPath another folder', DIRECT, squash({ hooksPath: '.git/hooks' }), true, 'not under the gate', /core\.hooksPath is not \.githooks/],
    ['17 HEAD\'s .githooks differing from fetched main\'s', DIRECT, squash({ githooks: ['c'.repeat(40), 'f'.repeat(40)] }), true, 'not under the gate', /HEAD's \.githooks is not fetched main's/],
    ['18 .githooks with an uncommitted change', DIRECT, squash({ githooksStatus: ' M .githooks/pre-push\n' }), true, 'not under the gate', /\.githooks has uncommitted changes/],
    ['19 a ref named ORIG_HEAD', DIRECT, squash({ origHeadRefs: 'refs/heads/ORIG_HEAD\n' }), true, 'not the squash', /a ref named ORIG_HEAD exists, so ORIG_HEAD is ambiguous/],
    ['20 core.hooksPath .githooks with a trailing space', DIRECT, squash({ hooksPath: '.githooks ' }), true, 'not under the gate', /core\.hooksPath is not \.githooks/],
    ['21 a pre-push the session user cannot execute', DIRECT, squash({ prePushExecutable: false }), true, 'not under the gate', /\.githooks\/pre-push is not executable/],
    ['22 a pre-push the session user cannot execute, on win32', DIRECT, { squash: { prePushExecutable: false }, platform: 'win32' }, true, 'admitted'],
    ['23 only a descendant of a ref named ORIG_HEAD', DIRECT, squash({ origHeadRefs: 'refs/heads/ORIG_HEAD/notes\n' }), true, 'admitted'],
    ['24 core.hooksPath .githooks with a trailing carriage return', DIRECT, squash({ hooksPath: '.githooks\r' }), true, 'not under the gate', /core\.hooksPath is not \.githooks/],
    ['25 only refs/remotes/ORIG_HEAD/HEAD', DIRECT, squash({ origHeadRefs: 'refs/remotes/ORIG_HEAD/HEAD\n' }), true, 'not the squash', /a ref named ORIG_HEAD exists, so ORIG_HEAD is ambiguous/],
    ['Q1 from src, the top\'s .githooks with an uncommitted change', DIRECT, fromSource({ githooksStatus: ' M .githooks/pre-push\n' }), true, 'not under the gate', /\.githooks has uncommitted changes/],
    ['Q2 from src, a top pre-push the session user cannot execute', DIRECT, fromSource({ prePushExecutable: false }), true, 'not under the gate', /\.githooks\/pre-push is not executable/],
    ['S1 literal pathspecs, the top\'s .githooks with an uncommitted change', DIRECT, { env: { GIT_LITERAL_PATHSPECS: '1' }, ...squash({ githooksStatus: ' M .githooks/pre-push\n' }) }, true, 'not under the gate', /\.githooks has uncommitted changes/],
    ['T1 the top\'s edited pre-push marked assume-unchanged', DIRECT, squash({ githooksStatus: ' M .githooks/pre-push\n', indexTag: 'h' }), true, 'not under the gate', /\.githooks/],
    ['T2 the top\'s edited pre-push marked skip-worktree', DIRECT, squash({ githooksStatus: ' M .githooks/pre-push\n', indexTag: 'S' }), true, 'not under the gate', /\.githooks/],
    ['T3 the top\'s edited pre-push with a core.fsmonitor that reports no change', DIRECT, squash({ githooksStatus: ' M .githooks/pre-push\n', fsmonitor: true }), true, 'not under the gate', /\.githooks/],
    ['U1 a same-size edit to the top\'s pre-push the index reports clean', DIRECT, squash({ edited: ['pre-push'] }), true, 'not under the gate', /\.githooks has uncommitted changes/],
    ['U2 a symbolic link in the top\'s .githooks', DIRECT, squash({ topHooks: [{ name: 'pre-push', file: false }] }), true, 'not under the gate', /\.githooks has uncommitted changes/],
    ['U3 fetched main\'s .githooks holding a commit entry', DIRECT, squash({ mainHooks: [['100755', 'blob', '5'.repeat(40), 'pre-push'], ['160000', 'commit', '7'.repeat(40), 'vendor']] }), true, 'not under the gate', /\.githooks is not fetched main's/],
    [
      'V1 the top\'s pre-commit, matching fetched main\'s bytes, without the execute bit fetched main\'s mode 100755 records',
      DIRECT,
      squash({
        mainHooks: [['100755', 'blob', '5'.repeat(40), 'pre-push'], ['100755', 'blob', '9'.repeat(40), 'pre-commit']],
        topHooks: [{ name: 'pre-push', file: true }, { name: 'pre-commit', file: true, executable: false }],
      }),
      true,
      'not under the gate',
      /\.githooks has uncommitted changes/,
    ],
  ];
  const outcomes = (pick) => Object.fromEntries(rows.map((row) => [row[0], pick(row)]));
  assert.deepEqual(
    outcomes(([, command, fixture, coordinated, , cause]) => verdict(reasonFor(command, fixture, coordinated), cause)),
    outcomes(([, , , , expected, cause]) => (cause === undefined ? expected : `${expected} naming ${cause.source}`)),
  );
});

/** @typedef {{ verified?: boolean, coordinated?: boolean, appRun?: boolean, contractHold?: () => string }} DeliveryMark `contractHold` is a pinned Codex job's own */

// The test owns this verified context. Only the Git and provider reads cross a simulated boundary.
/**
 * @param {string} command
 * @param {PreApprovedFixture} fixture
 * @param {DeliveryMark} [mark]
 * @param {{ from?: string, options?: object }} [home] a home session's folder, and the further blockReason options it passes
 */
function pinnedDelivery(command, fixture, { verified = true, coordinated = false, appRun = false, contractHold } = {}, { from, options = {} } = {}) {
  const pinnedReads = [];
  const run = preApprovedRun({ ...fixture, boundCard: '7', pinnedReads });
  const worktree = realpathSync(run.cwd);
  const context = verified ? {
    codexHerdr: {
      root: realpathSync(dirname(dirname(CODE_DIRECTORY))),
      repositoryId: ORIGIN_ID,
      worktree,
      card: 7,
      runStart: RUN_START,
      threadId: '11111111-1111-4111-8111-111111111111',
      ...(contractHold && { contractHold }),
    },
  } : coordinated ? { coordinated: true } : {};
  const unexpected = [];
  const observed = (read) => (...args) => {
    try {
      return read(...args);
    } catch (error) {
      if (/** @type {Error} */ (error).message.startsWith('unexpected read: ')) unexpected.push(/** @type {Error} */ (error).message);
      throw error;
    }
  };
  // The folder each git read runs in.
  const folders = [];
  const git = (args, directory) => {
    folders.push(directory);
    return run.preApproved.git(args, directory);
  };
  const reason = blockReason(command, { ...inJob, cwd: from ?? run.cwd }, {
    appRun,
    publication: { git: observed(git), exec: observed(run.preApproved.exec) },
    ...options,
    preApproved: {
      ...run.preApproved, ...context, git: observed(git), exec: observed(run.preApproved.exec),
      executable: observed(run.preApproved.executable), listHooks: observed(run.preApproved.listHooks),
    },
  });
  assert.deepEqual(unexpected, [], command);
  return { reason, calls: [...run.calls, ...pinnedReads], folders };
}

function heldPinnedVersions(t, body) {
  const identity = identityOf(body);
  const cwd = sessionDirectory({ 'body.md': body }, (remove) => t.after(remove));
  const withNote = sessionDirectory({ 'body.md': body }, (remove) => t.after(remove));
  writeFileSync(join(withNote, '.claude/worklog/job_7-owner-answer.md'), `${ownerAnswer(HEAD_COMMIT, identity, 'yes')}\n`);
  const issue = { labels: labelsOf('show-me-first') };
  return [
    { label: 'the verified binding alone', fixture: { cwd, issue } },
    {
      label: 'an owner answer on the card',
      fixture: {
        cwd, issue,
        comments: [OWN_CLAIM, cardComment('owner', '2026-11-04T12:30:00Z', ownerAnswer(HEAD_COMMIT, identity, 'yes'))],
      },
    },
    { label: 'the legacy local owner note', fixture: { cwd: withNote, issue } },
  ];
}

const PINNED_MERGE = `gh pr merge --squash --delete-branch --match-head-commit ${HEAD_COMMIT} 12`;
const PINNED_PULL = {
  number: 12, state: 'OPEN', headRefName: 'job/7', baseRefName: 'main', baseRefOid: 'b'.repeat(40),
  headRepository: { id: ORIGIN_ID }, isCrossRepository: false, headRefOid: HEAD_COMMIT, isDraft: false, autoMergeRequest: null,
  isInMergeQueue: false, isMergeQueueEnabled: false,
};

test('728 a post-Ready CI note uses a comment and leaves the reviewed merge pin intact', () => {
  const references = new URL('../../.agents/skills/resume/references/', import.meta.url);
  const deliver = readFileSync(new URL('deliver.md', references), 'utf8');
  const herdr = readFileSync(new URL('herdr-job.md', references), 'utf8');
  const notes = deliver.split(/^### Post-Ready CI notes\r?$/m)[1]?.split(/^#{1,3} /m)[0] ?? '';
  const commands = Array.from(notes.matchAll(/`(gh\s[^`]+)`/g), ([, command]) => command);
  assert.deepEqual(commands, ['gh pr comment <pr> --body-file <note>'], 'Post-Ready CI notes must use only gh pr comment');
  assert.match(herdr, /\]\(deliver\.md#post-ready-ci-notes\)/);
  const codex = herdr.split(/^## Codex Herdr jobs\r?$/m)[1]?.split(/^#{1,2} /m)[0] ?? '';
  const merge = codex.match(/`(gh pr merge [^`]+)`/)?.[1];
  assert.equal(merge, 'gh pr merge --squash --delete-branch --match-head-commit <head> <number>');

  const number = String(PINNED_PULL.number);
  const comment = commands[0].replace('<pr>', number).replace('<note>', 'note.md');
  const pinned = merge.replace('<head>', HEAD_COMMIT).replace('<number>', number);
  const reviewed = { pinnedPull: PINNED_PULL };
  assert.equal(pinnedDelivery(comment, reviewed).reason, '', comment);
  assert.equal(pinnedDelivery(pinned, reviewed).reason, '', pinned);
  const moved = { pinnedPull: { ...PINNED_PULL, headRefOid: ANSWERED_COMMIT } };
  assert.match(pinnedDelivery(pinned, moved).reason, /different or unreadable head/);
});

// The pinned merge cases for one Herdr mark, `options` as pinnedDelivery takes them: a merge pinned to no full head,
// to another head, or whose head has moved refuses naming the head, an --admin merge refuses as in every session, a
// marked card or an unreadable review refuses with its cause, and the pinned merge of the checked current head is
// admitted in any flag order and in a chain. Returns the admitted merge's reads.
function pinnedMergeCases(t, options) {
  const commandFor = (head, number) => `gh pr merge --squash --delete-branch --match-head-commit ${head} ${number}`;
  const merge = PINNED_MERGE;
  const pull = PINNED_PULL;
  const headLapse = /--match-head-commit|(?=.*\b(?:head|commit)\b)(?=.*(?:match|changed|differ|moved))/i;
  const holdLapse = /wait reason holds.*\bshow-me-first\b/;

  const refusals = [];
  const refuse = (label, command, fixture, cause, reads = []) => {
    const verdict = pinnedDelivery(command, { pinnedPull: pull, ...fixture }, options);
    refusals.push({ label, verdict, cause, reads });
  };
  for (const [label, command] of [
    ['legacy unpinned auto-merge', 'gh pr merge --auto --squash --delete-branch 12'],
    ['abbreviated expected head', commandFor(HEAD_COMMIT.slice(0, 12), '12')],
    ['uppercase expected head', commandFor(HEAD_COMMIT.toUpperCase(), '12')],
    ['symbolic expected head', commandFor('HEAD', '12')],
    ['different literal expected head', commandFor(ANSWERED_COMMIT, '12')],
  ]) refuse(label, command, {}, headLapse);
  refuse('local head has moved', merge, { localHead: ANSWERED_COMMIT }, headLapse, [(call) => call === 'git rev-parse HEAD']);
  refuse('remote pull request head has moved', merge, { pinnedPull: { ...pull, headRefOid: ANSWERED_COMMIT } }, headLapse);
  for (const { label, fixture } of heldPinnedVersions(t, CLEAR)) refuse(label, merge, fixture, holdLapse);
  // The saved review and the published body are hostile input: an unreadable copy refuses.
  const session = (files) => sessionDirectory(files, (remove) => t.after(remove));
  refuse('unreadable published review', merge, { pullBody: new Error('fixture provider read failed') }, /published body.*provider read failed/i);
  refuse('published review without a run-log receipt', merge, { pullBody: edit(CLEAR, `${RECEIPT}\n`, '') },
    /publishes nothing: the published body of pull request #12 carries no run-log receipt/);
  const emptyCommand = edit(RECEIPT, '["npm","run","lint"]', '[]');
  refuse('published run-log receipt with an empty command', merge, { pullBody: edit(CLEAR, RECEIPT, emptyCommand) },
    /publishes nothing: the published body of pull request #12 carries no run-log receipt/);
  refuse('malformed saved review bytes', merge, { cwd: session({ 'body.md': Buffer.from([0xff]) }) }, /saved.*(?:UTF-8|readable|invalid)|body\.md/i);

  for (const { label, verdict, cause, reads } of refusals) {
    assert.match(verdict.reason, cause, label);
    for (const read of reads) assert.ok(verdict.calls.some(read), `${label}: ${JSON.stringify(verdict.calls)}`);
  }
  const { reason, calls } = pinnedDelivery(merge, { pinnedPull: pull }, options);
  assert.equal(reason, '', 'a Herdr job may merge the exact checked head without a hold');
  assert.ok(calls.some((call) => isGraphql(call) && call.endsWith('-F number=7')), 'the job card is an independent read');
  for (const read of ['git rev-parse HEAD', 'gh pr view 12 --json body']) assert.ok(calls.includes(read), read);
  assert.equal(pinnedDelivery(`${merge} --admin`, { pinnedPull: pull }, options).reason, REASON_ADMIN, 'added admin flag');
  for (const command of [`gh pr merge --delete-branch --squash --match-head-commit ${HEAD_COMMIT} 12`, `${merge} && pwd`]) {
    assert.equal(pinnedDelivery(command, { pinnedPull: pull }, options).reason, '', command);
  }
  return calls;
}

// existing behaviour, but for the merges outside a Herdr job, which are new: a bounded desktop run and an unmarked
// session merge in their ordinary forms, the pinned one included, and a verified Codex Herdr job merges only the pinned
// checked head.
test('929 pins a Codex Herdr pull request merge to the checked head', (t) => {
  assert.ok(pinnedMergeCases(t, {}).includes('git rev-parse --show-toplevel'), 'the verified route reads its bound worktree');

  const appRun = { verified: false, appRun: true };
  assert.match(pinnedDelivery('gh pr merge --auto --squash --delete-branch 12', {}, appRun).reason, /--match-head-commit/, 'legacy auto-merge');
  assert.equal(pinnedDelivery(PINNED_MERGE, { pinnedPull: PINNED_PULL }, appRun).reason, '', 'pinned merge outside verified Herdr');
  assert.equal(blockReason(PINNED_MERGE, inJob, CLEAR_PUBLICATION), '', 'ordinary merge');
});

// existing behaviour: a coordinated Claude Code Herdr job merges as a Codex Herdr job does, only through the pinned merge
// of the current head, the guard reading the show-me-first marker at submission; the legacy unpinned merge, a stale pin
// and a marker refuse.
test('967 a Claude Code Herdr job merges only the pinned checked head', (t) => {
  pinnedMergeCases(t, { verified: false, coordinated: true });
});

// new behaviour: the saved write-up lives at the worktree top, so a coordinated job that has moved into a subdirectory
// still finds it there and its pinned merge of the checked head passes.
test('a coordinated Claude Code Herdr job merges from a subdirectory, reading its saved write-up at the worktree top', (t) => {
  const cwd = sessionDirectory({ 'body.md': CLEAR }, (remove) => t.after(remove));
  mkdirSync(join(cwd, 'src'));
  const { reason } = pinnedDelivery(`cd src && ${PINNED_MERGE}`, { cwd, pinnedPull: PINNED_PULL }, { verified: false, coordinated: true });
  assert.equal(reason, '');
});

// new behaviour: a Herdr job, under either mark, publishes only the head its review named. The saved write-up and the
// published body each carry one `Reviewed commit:` line under Evidence equal to the checked HEAD; a stale commit refuses
// naming both commits, and a missing or doubled line refuses as naming no single reviewed commit.
test('967 a Herdr publication needs the head its review named', (t) => {
  // The job's commit before a same-patch rebase moved it to HEAD_COMMIT, and the commit HEAD_COMMIT adds an empty
  // commit to.
  const beforeRebase = 'b4ea5e00'.repeat(5);
  const beforeEmpty = 'e3e3e3e3'.repeat(5);
  const reviewed = `Reviewed commit: ${HEAD_COMMIT}\n`;
  const variants = [
    ['naming the commit before a same-patch rebase', edit(CLEAR, reviewed, `Reviewed commit: ${beforeRebase}\n`), `covered ${beforeRebase}`],
    ['naming the commit HEAD adds an empty commit to', edit(CLEAR, reviewed, `Reviewed commit: ${beforeEmpty}\n`), `covered ${beforeEmpty}`],
    ['without the line', edit(CLEAR, reviewed, ''), 'no single'],
    ['with the line doubled', edit(CLEAR, reviewed, reviewed + reviewed), 'no single'],
    ['malformed, an abbreviated commit', edit(CLEAR, reviewed, `Reviewed commit: ${HEAD_COMMIT.slice(0, 12)}\n`), 'no single'],
    ['malformed, an upper-case commit', edit(CLEAR, reviewed, `Reviewed commit: ${HEAD_COMMIT.toUpperCase()}\n`), 'no single'],
    // existing behaviour: a `Review carried from:` line beside the one line is admitted.
    ['with a Review carried from line beside it',edit(CLEAR, reviewed, reviewed + `Review carried from: ${beforeRebase}\n`), 'admitted'],
    ['with the line only under Review', edit(edit(CLEAR, reviewed, ''), `${REVIEW_LINE}\n`, `${REVIEW_LINE}\n${reviewed}`), 'no single'],
  ];
  const verdict = (reason) => {
    if (reason === '') return 'admitted';
    const covered = /the review covered ([0-9a-f]{40}), not ([0-9a-f]{40})/.exec(reason);
    if (covered && covered[2] === HEAD_COMMIT) return `covered ${covered[1]}`;
    return /names no single Reviewed commit/.test(reason) ? 'no single' : reason;
  };
  const actual = {};
  const expected = {};
  for (const [mark, options] of /** @type {[string, DeliveryMark][]} */ ([['Codex Herdr', {}], ['Claude Code coordinated', { verified: false, coordinated: true }]])) {
    const judge = (saved, published) => verdict(pinnedDelivery(PINNED_MERGE, {
      pinnedPull: PINNED_PULL, cwd: sessionDirectory({ 'body.md': saved }, (remove) => t.after(remove)), pullBody: published,
    }, options).reason);
    actual[`${mark}: both bodies naming HEAD`] = judge(CLEAR, CLEAR);
    expected[`${mark}: both bodies naming HEAD`] = 'admitted';
    for (const [label, body, outcome] of variants) {
      actual[`${mark}: the saved write-up ${label}`] = judge(body, CLEAR);
      expected[`${mark}: the saved write-up ${label}`] = outcome;
      actual[`${mark}: the published body ${label}`] = judge(CLEAR, body);
      expected[`${mark}: the published body ${label}`] = outcome;
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: a Herdr job, under either mark, merges a write-up that defers findings to the owner only where the
// owner's approval at HEAD, the commit status `fabraik/owner-deferral`, names the deferred count and the review
// fingerprint of both the saved write-up and the published body: the SHA-256 of each one's disclosed Failed and Untested
// lines and its text from its one `## Review` line through its last non-empty line, each line followed by a line feed,
// computed here over those literal lines and the suffix the fixture ends with. A missing approval, one on another head,
// a published review or disclosed line that
// differs from the approved one, and an unreadable status reply each refuse; marking ready reads no status, and a merge
// deferring nothing reads the status at HEAD, so a disclosed line in bodies deferring nothing is refused after that read
// where no approval of testing gaps covers it. A merge refuses, before any status read, a deferring body missing its
// Failed or Untested line, and refuses an Untested line still reading run-before-merge. The expected outcomes come from
// card #213's acceptance criteria 1 and 2, card #486's acceptance criteria 1 to 3 and card #522's.
test("ANTI-REGRESSION: a Herdr merge of owner-deferred findings needs the owner's approval of that review at HEAD", (t) => {
  const HOLD = `${PRE_APPROVED}merges nothing while an owner-deferred finding lacks the owner's approval of that review at HEAD`;
  const DISCLOSED = `${PRE_APPROVED}merges nothing while a disclosed Failed or Untested line lacks approval of that review at HEAD`;
  const SENTINEL = `${PRE_APPROVED}merges nothing while an Untested line still reads run-before-merge`;
  const LABELS = `${PRE_APPROVED}merges nothing while a body deferring a finding lacks its Failed or Untested line`;
  const BLANK = `${PRE_APPROVED}merges nothing while a body deferring a finding leaves its Failed or Untested line blank`;
  const UNREADABLE = `the commit status of ${HEAD_COMMIT} is unreadable`;
  const deferredSection = (finding) => ['', 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1', '',
    '<details>', '<summary>Review findings</summary>', '', finding, '', '</details>', ''].join('\n');
  const finding = '- The retry message names no cause; deferred to #214.';
  const section = deferredSection(finding);
  const deferred = edit(edit(CLEAR, 'Nothing', finding), `## Review\n\n${REVIEW_LINE}\n`, `## Review\n${section}`);
  assert.ok(deferred.endsWith(`## Review\n${section}`), 'the deferred write-up ends with its Review section');
  const replaced = edit(deferred, section, deferredSection('- The cache key ignores the locale; deferred to #215.'));
  const deferredLine = 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1';
  // new behaviour: once either body defers a finding, both must carry the approved count and fingerprint, so a published
  // body that drops the finding to a balanced deferred=0, or whose review line is unreadable, is refused.
  const dropped = edit(deferred, section, ['', REVIEW_LINE, ''].join('\n'));
  const unreadableLine = edit(deferred, `${deferredLine}\n`, '');
  const approval = (sha) => JSON.stringify({ sha, total_count: 2, statuses: [
    { context: 'ci/tests', state: 'success', description: 'All tests passed', target_url: null },
    { context: 'fabraik/owner-deferral', state: 'success', target_url: null,
      description: `Owner approved 1 deferred finding at review ${createHash('sha256').update(`## Review\n${section}`).digest('hex')}` },
  ] });
  const approved = { [HEAD_COMMIT]: approval(HEAD_COMMIT) };
  // Card #486: the approval at HEAD, naming the pinned pull request, of one deferred finding over the disclosed Failed and
  // Untested lines `disclosed` and the Review suffix, the plan's fixed encoding written out over the literal lines.
  const approvedOver = (...disclosed) => ({ [HEAD_COMMIT]: JSON.stringify({ sha: HEAD_COMMIT, total_count: 1, statuses: [
    { context: 'fabraik/owner-deferral', state: 'success', target_url: 'https://github.com/acme/widgets/pull/12',
      description: `Owner approved 1 deferred finding at review ${createHash('sha256').update([...disclosed, `## Review\n${section}`].join('\n')).digest('hex')}` },
  ] }) });
  const D = ['Failed: lint flake, passed on rerun', 'Untested: Windows smoke, follow-up #9'];
  const disclosing = edit(edit(deferred, 'Failed: none', D[0]), 'Untested: none', D[1]);
  const disclosedApproved = approvedOver(...D);
  const noneApproved = approvedOver();
  const statusRead = /^gh api repos\/acme\/widgets\/commits\/[0-9a-f]{40}\/status\?per_page=100$/;
  const pinnedMerge = { pinnedPull: PINNED_PULL };
  // Each row: its label, the command, its pull request, the saved write-up, the published body, the status replies, the
  // outcome, and whether the guard reads a commit status.
  const rows = /** @type {[string, string, PreApprovedFixture, string, string, Record<string, string>, string, boolean][]} */ ([
    ['an approval at HEAD covering both bodies', PINNED_MERGE, pinnedMerge, deferred, deferred, approved, 'admitted', true],
    ['no approval at HEAD', PINNED_MERGE, pinnedMerge, deferred, deferred, {}, 'held', true],
    ['an approval on another head only', PINNED_MERGE, pinnedMerge, deferred, deferred, { [ANSWERED_COMMIT]: approval(ANSWERED_COMMIT) }, 'held', true],
    ['a published review that differs from the approved one', PINNED_MERGE, pinnedMerge, deferred, replaced, approved, 'held', true],
    ['a published body dropping the approved finding to a balanced deferred=0', PINNED_MERGE, pinnedMerge, deferred, dropped, approved, 'held', true],
    ['a published body whose review line is unreadable', PINNED_MERGE, pinnedMerge, deferred, unreadableLine, approved, 'held', true],
    ['an unreadable status reply', PINNED_MERGE, pinnedMerge, deferred, deferred, { [HEAD_COMMIT]: 'not JSON' }, 'unreadable', true],
    ['marking ready with no approval', READY, { pinnedPull: { ...PINNED_PULL, isDraft: true } }, deferred, deferred, {}, 'admitted', false],
    ['a merge deferring nothing', PINNED_MERGE, pinnedMerge, CLEAR, CLEAR, {}, 'admitted', true],
    ['g1: both bodies deferring and disclosing under an approval covering them', PINNED_MERGE, pinnedMerge, disclosing, disclosing, disclosedApproved, 'admitted', true],
    ['g2: a published Untested line edited after the approval', PINNED_MERGE, pinnedMerge, disclosing,
      edit(disclosing, D[1], 'Untested: Windows smoke, follow-up #10'), disclosedApproved, 'held', true],
    ['g3: both bodies disclosing with the deferral dropped to a balanced deferred=0', PINNED_MERGE, pinnedMerge,
      edit(disclosing, section, ['', REVIEW_LINE, ''].join('\n')), edit(disclosing, section, ['', REVIEW_LINE, ''].join('\n')), disclosedApproved, 'disclosed', true],
    ['g4: a published Failed none line blanked after the approval', PINNED_MERGE, pinnedMerge, deferred, edit(deferred, 'Failed: none', 'Failed:'), noneApproved, 'held', true],
    ['g5: both approved bodies reading Untested run-before-merge with no record', PINNED_MERGE, pinnedMerge,
      edit(deferred, 'Untested: none', 'Untested: run-before-merge'), edit(deferred, 'Untested: none', 'Untested: run-before-merge'), noneApproved, 'sentinel', true],
    ['g6: a published body deferring a finding without its Untested line', PINNED_MERGE, pinnedMerge, deferred, edit(deferred, 'Untested: none\n', ''), noneApproved, 'labels', false],
    ['g7: both bodies deferring with a blank Failed line under an approval covering it', PINNED_MERGE, pinnedMerge,
      edit(disclosing, D[0], 'Failed:'), edit(disclosing, D[0], 'Failed:'), approvedOver('Failed:', D[1]), 'blank', false],
    ['g8: both bodies deferring with a blank Untested line under an approval covering it', PINNED_MERGE, pinnedMerge,
      edit(disclosing, D[1], 'Untested:'), edit(disclosing, D[1], 'Untested:'), approvedOver(D[0], 'Untested:'), 'blank', false],
    ['g9: both bodies deferring with a Failed line holding only a no-break space under an approval covering it', PINNED_MERGE, pinnedMerge,
      edit(disclosing, D[0], 'Failed: \u00a0'), edit(disclosing, D[0], 'Failed: \u00a0'), approvedOver('Failed: \u00a0', D[1]), 'blank', false],
  ]);
  const verdict = (reason) => {
    if (reason === '') return 'admitted';
    if (reason === HOLD) return 'held';
    if (reason === DISCLOSED) return 'disclosed';
    if (reason === SENTINEL) return 'sentinel';
    if (reason === LABELS) return 'labels';
    if (reason === BLANK) return 'blank';
    return reason.startsWith(PRE_APPROVED) && reason.includes(UNREADABLE) ? 'unreadable' : reason;
  };
  const actual = {};
  const expected = {};
  for (const [mark, options] of HERDR_MARKS) {
    for (const [label, command, fixture, saved, published, statuses, outcome, reads] of rows) {
      const cwd = sessionDirectory({ 'body.md': saved }, (remove) => t.after(remove));
      const { reason, calls } = pinnedDelivery(command, { ...fixture, cwd, pullBody: published, statuses }, options);
      actual[`${mark}: ${label}`] = { verdict: verdict(reason), statusRead: calls.some((call) => statusRead.test(call)) };
      expected[`${mark}: ${label}`] = { verdict: outcome, statusRead: reads };
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: card #700 claim C3. A Herdr job, under either mark, readies and merges a saved write-up and published
// body carrying the same whole review findings record, and refuses, before any status read, a damaged published record
// and a published body without the saved body's record. Oracle: the plan's literal record and messages.
test('ANTI-REGRESSION: a Herdr job publishes no damaged or mismatched review findings record', (t) => {
  const recorded = edit(CLEAR, `${REVIEW_LINE}\n`, [REVIEW_LINE, '', '<details>', '', '<summary>Review findings</summary>', '',
    '```json fabraik-review-findings', '{"format":1,"findings":[]}', '```', '', '</details>', ''].join('\n'));
  const cwd = sessionDirectory({ 'body.md': recorded }, (remove) => t.after(remove));
  const statusRead = /^gh api repos\/acme\/widgets\/commits\/[0-9a-f]{40}\/status\?per_page=100$/;
  const published = 'the published body of pull request #12';
  // Each row: its label, the published body and the refusal, empty where the job publishes.
  const rows = /** @type {[string, string, string][]} */ ([
    ['matching records', recorded, ''],
    ['a damaged published record', edit(recorded, '"findings":[]}', '"findings":[] }'),
      `${PRE_APPROVED}publishes nothing: ${published} has a damaged review findings record: it is not in the form the renderer writes. Render it again with node scripts/job-evidence.mjs and copy the whole block`],
    ['a published body without the record', CLEAR,
      `${PRE_APPROVED}publishes nothing: the saved write-up and ${published} carry different review findings records: publish the saved write-up again`],
  ]);
  const commands = /** @type {[string, PreApprovedFixture][]} */ ([
    [READY, { pinnedPull: { ...PINNED_PULL, isDraft: true } }],
    [PINNED_MERGE, { pinnedPull: PINNED_PULL }],
  ]);
  const actual = {};
  const expected = {};
  for (const [mark, options] of HERDR_MARKS) {
    for (const [label, pullBody, refusal] of rows) {
      for (const [command, fixture] of commands) {
        const { reason, calls } = pinnedDelivery(command, { ...fixture, cwd, pullBody }, options);
        const row = `${mark}, ${label}: ${command}`;
        actual[row] = refusal === '' ? { reason } : { reason, statusRead: calls.some((call) => statusRead.test(call)) };
        expected[row] = refusal === '' ? { reason: '' } : { reason: refusal, statusRead: false };
      }
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: card #522, claim C1. A Herdr job, under either mark, merges bodies that defer nothing and disclose a
// Failed or Untested line only where each carries one plain settled Review line and the owner's acceptance at HEAD, the
// status `fabraik/owner-deferral` reading `Owner accepted disclosed testing gaps at review <fingerprint>` and naming
// pull request 12, covers both: the SHA-256 of each one's disclosed lines and its text from its one `## Review` line
// through its last non-empty line, each line followed by a line feed, computed here over those literal lines and the
// suffix. A raw label line the guard reads differently
// refuses naming its label and line number, never its text, and a Review line the guard cannot read, leaves unbalanced or
// unsettled refuses, before any approval counts; a clear body's Review line may follow prose, and a disclosing body's
// Review line not first in its section takes no acceptance, a fallback-declared review or a blank or missing label takes
// no acceptance, and clear bodies under an acceptance that no longer matches them refuse, as an unreadable
// status reply does. Oracle: the card's acceptance criteria and the owner's answer leaving fallback reviews out.
// The guard's refusal of a saved write-up whose `label` line at 1-based `number`, counting every line break, reads
// differently in its plain text and the guard's reading, and that number for `line` in `body`.
const CONFLICT = (label, number) => `${PRE_APPROVED}merges nothing while the saved write-up shows the ${label} label at line ${number}, counting every line break, differently in its plain text and the guard's reading: rewrite that line`;
const lineOf = (body, line) => {
  const at = body.split(/\r\n|[\n\r\p{Zl}\p{Zp}]/u).indexOf(line);
  assert.ok(at !== -1, `the write-up holds the line ${line}`);
  return at + 1;
};
test("ANTI-REGRESSION: a Herdr merge of a zero-deferred review needs a valid Review block and the owner's approval of its disclosed Failed and Untested lines at HEAD", (t) => {
  const DISCLOSED = `${PRE_APPROVED}merges nothing while a disclosed Failed or Untested line lacks approval of that review at HEAD`;
  const REVIEW_HOLD = `${PRE_APPROVED}merges nothing while a Review block it must judge is unreadable, unbalanced or unsettled`;
  const CLEARED = `${PRE_APPROVED}merges nothing while the approval of testing gaps at HEAD no longer matches its review`;
  const UNREADABLE = `the commit status of ${HEAD_COMMIT} is unreadable`;
  const D = ['Failed: lint flake, passed on rerun', 'Untested: Windows smoke, follow-up #9'];
  const disclosing = (body) => edit(edit(body, 'Failed: none', D[0]), 'Untested: none', D[1]);
  const plain = `\n${REVIEW_LINE}\n`;
  // The write-up with the text after its `## Review` heading line replaced by `section`.
  const withSection = (body, section) => edit(body, `## Review\n${plain}`, `## Review\n${section}`);
  // The owner's acceptance at HEAD of the testing gaps over the literal `lines`, naming pull request `pull`.
  const acceptedOver = (lines, pull = 12) => ({ [HEAD_COMMIT]: JSON.stringify({ sha: HEAD_COMMIT, total_count: 1, statuses: [
    { context: 'fabraik/owner-deferral', state: 'success', target_url: `https://github.com/acme/widgets/pull/${pull}`,
      description: `Owner accepted disclosed testing gaps at review ${createHash('sha256').update(lines.join('\n')).digest('hex')}` },
  ] }) });
  const body = disclosing(CLEAR);
  assert.ok(body.endsWith(`## Review\n${plain}`), 'the disclosing write-up ends with its Review section');
  const original = acceptedOver([...D, `## Review\n${plain}`]);
  const fallbackSection = ['', REVIEW_LINE, '', 'Primary review fallback: completed=codex unavailable=claude-code cause=quota evidence=Claude Code reported its usage limit on dispatch.', ''].join('\n');
  const collapsedSection = ['', '<details>', '<summary>Review</summary>', '', REVIEW_LINE, '', '<details>', '<summary>Review findings</summary>', '', '</details>', '</details>', ''].join('\n');
  const reviewLine = (line) => edit(body, REVIEW_LINE, line);
  const commentAltered = reviewLine(`<!-- -->${REVIEW_LINE}`);
  const credential = edit(CLEAR, 'Untested: none', 'Untested: none\n\n```\nFailed: password=synthetic-credential-0000\n```');
  const separated = edit(body, D[1], `${D[1]}\nNote: a\r<!-- c -->Failed: a second note`);
  const hidden = edit(body, D[0], `<!-- x -->Untested: the macOS runner\n${D[0]}`);
  // Each row: its label, the saved write-up and published body, the status replies (none where it is undefined) and the outcome.
  const rows = /** @type {[string, string, Record<string, string> | undefined, string][]} */ ([
    ['both bodies covered by an acceptance naming pull request 12', body, original, 'admitted'],
    ['no acceptance', body, {}, 'disclosed'],
    ['an Untested line edited after the acceptance', edit(body, D[1], 'Untested: Windows smoke, follow-up #10'), original, 'disclosed'],
    ['a still-valid Review line edited after the acceptance', reviewLine(REVIEW_LINE.replace('rounds=1', 'rounds=2')), original, 'disclosed'],
    ['an acceptance naming pull request 13', body, acceptedOver([...D, `## Review\n${plain}`], 13), 'disclosed'],
    ['a fallback-declared review under an acceptance of its own fingerprint', withSection(body, fallbackSection),
      acceptedOver([...D, `## Review\n${fallbackSection}`]), 'disclosed'],
    ['a blank Untested line under an acceptance of its own fingerprint', edit(body, D[1], 'Untested:'),
      acceptedOver([D[0], 'Untested:', `## Review\n${plain}`]), 'disclosed'],
    ['a missing Untested line under an acceptance of its own fingerprint', edit(body, `${D[1]}\n`, ''),
      acceptedOver([D[0], `## Review\n${plain}`]), 'disclosed'],
    ['a body disclosing only a Failed line under an acceptance of its own fingerprint', edit(body, D[1], 'Untested: none'), acceptedOver([D[0], `## Review\n${plain}`]), 'admitted'],
    ['a body disclosing only an Untested line under an acceptance of its own fingerprint', edit(body, D[0], 'Failed: none'), acceptedOver([D[1], `## Review\n${plain}`]), 'admitted'],
    ['a disclosing body with no Review line', edit(body, `${REVIEW_LINE}\n`, ''), undefined, 'review'],
    ['a disclosing body with a malformed Review line', reviewLine(REVIEW_LINE.replace('rounds=1', 'rounds=one')), undefined, 'review'],
    ['a disclosing body with an unbalanced Review line', reviewLine(REVIEW_LINE.replace('raised=0', 'raised=1')), undefined, 'review'],
    ['a disclosing body with a Review line of no rounds', reviewLine(REVIEW_LINE.replace('rounds=1', 'rounds=0')), undefined, 'review'],
    ['a disclosing body with a collapsed Review line', withSection(body, collapsedSection), undefined, 'disclosed'],
    ['a clear body whose Review line follows a plain prose line in its section',
      edit(CLEAR, `## Review\n\n${REVIEW_LINE}`, `## Review\n\nThe review settled.\n\n${REVIEW_LINE}`), {}, 'admitted'],
    ['a disclosing body whose Review line follows a <details> left open in an earlier section',
      edit(body, 'Nothing', 'Nothing\n<details>'), undefined, 'disclosed'],
    ['a disclosing body whose Review line an HTML comment alters', commentAltered, undefined, CONFLICT('Review', lineOf(commentAltered, `<!-- -->${REVIEW_LINE}`))],
    ['a clear body with a fenced Failed example carrying a credential-shaped value', credential, {},
      CONFLICT('Failed', lineOf(credential, 'Failed: password=synthetic-credential-0000'))],
    ['a disclosing body with a Failed line after a carriage return and a comment', separated, undefined,
      CONFLICT('Failed', lineOf(separated, '<!-- c -->Failed: a second note'))],
    ['a disclosing body whose comment-hidden Untested line precedes its Failed line', hidden, undefined, CONFLICT('Untested', lineOf(hidden, '<!-- x -->Untested: the macOS runner'))],
    ['a clear body with a malformed Review line', edit(CLEAR, REVIEW_LINE, REVIEW_LINE.replace('rounds=1', 'rounds=one')), undefined, 'review'],
    ['both bodies cleared to none under the acceptance', CLEAR, original, 'cleared'],
    ['a clear body with no status', CLEAR, {}, 'admitted'],
    ['a clear body with an unreadable status reply', CLEAR, { [HEAD_COMMIT]: 'not JSON' }, 'unreadable'],
  ]);
  const verdict = (reason) => {
    if (reason === '') return 'admitted';
    if (reason === DISCLOSED) return 'disclosed';
    if (reason === REVIEW_HOLD) return 'review';
    if (reason === CLEARED) return 'cleared';
    return reason.startsWith(PRE_APPROVED) && reason.includes(UNREADABLE) ? 'unreadable' : reason;
  };
  const actual = {};
  const expected = {};
  for (const [mark, options] of HERDR_MARKS) {
    for (const [label, writeUp, statuses, outcome] of rows) {
      const cwd = sessionDirectory({ 'body.md': writeUp }, (remove) => t.after(remove));
      const { reason } = pinnedDelivery(PINNED_MERGE, { pinnedPull: PINNED_PULL, cwd, pullBody: writeUp, statuses }, options);
      actual[`${mark}: ${label}`] = verdict(reason);
      expected[`${mark}: ${label}`] = outcome;
    }
  }
  assert.deepEqual(actual, expected);
  assert.ok(!Object.values(actual).some((reason) => reason.includes('synthetic-credential')), "no refusal carries a line's text");
});

// The guard fixtures of the testing-gaps merge tests below: the disclosing write-up, the owner's acceptance at HEAD over literal
// lines, and a judge returning each Herdr mark's verdict as admitted or disclosed (no covering approval).
function testingGapsMerge(t) {
  const DISCLOSED = `${PRE_APPROVED}merges nothing while a disclosed Failed or Untested line lacks approval of that review at HEAD`;
  const D = ['Failed: lint flake, passed on rerun', 'Untested: Windows smoke, follow-up #9'];
  const plain = `\n${REVIEW_LINE}\n`;
  const body = edit(edit(CLEAR, 'Failed: none', D[0]), 'Untested: none', D[1]);
  assert.ok(body.endsWith(`## Review\n${plain}`), 'the disclosing write-up ends with its Review section');
  const acceptedOver = (lines, actor = 'Owner') => ({ [HEAD_COMMIT]: JSON.stringify({ sha: HEAD_COMMIT, total_count: 1, statuses: [
    { context: 'fabraik/owner-deferral', state: 'success', target_url: 'https://github.com/acme/widgets/pull/12',
      description: `${actor} accepted disclosed testing gaps at review ${createHash('sha256').update(lines.join('\n')).digest('hex')}` },
  ] }) });
  const verdict = (reason) => (reason === '' ? 'admitted' : reason === DISCLOSED ? 'disclosed' : reason);
  const judge = (rows) => {
    const actual = {};
    const expected = {};
    for (const [mark, options] of HERDR_MARKS) {
      for (const [label, saved, published, statuses, outcome] of rows) {
        const cwd = sessionDirectory({ 'body.md': saved }, (remove) => t.after(remove));
        const { reason } = pinnedDelivery(PINNED_MERGE, { pinnedPull: PINNED_PULL, cwd, pullBody: published, statuses }, options);
        actual[`${mark}: ${label}`] = verdict(reason);
        expected[`${mark}: ${label}`] = outcome;
      }
    }
    assert.deepEqual(actual, expected);
  };
  return { D, plain, body, acceptedOver, judge };
}

// new behaviour: #490. The comment leaves the approved lines and Review suffix byte-identical.
test('490 ANTI-REGRESSION: Chief exact merge only', (t) => {
  const { D, plain, body, acceptedOver, judge } = testingGapsMerge(t);
  const clear = edit(body, D[0], 'Failed: none');
  const review = `## Review\n${plain}`;
  const approved = acceptedOver([D[1], review], 'Chief');
  const skipped = edit(clear, D[1], `${D[1]}\n<!-- Greptile review: skipped by owner -->`);
  judge([['exact approval', clear, clear, approved, 'admitted']]);
  judge([
    ['saved skip only', skipped, clear, approved, 'disclosed'],
    ['published skip only', clear, skipped, approved, 'disclosed'],
    ['changed published gap', clear, edit(clear, D[1], 'Untested: macOS'), approved, 'disclosed'],
    ['matching Failed disclosure', body, body, acceptedOver([...D, review], 'Chief'), 'disclosed'],
    ['owner may still accept both', body, body, acceptedOver([...D, review]), 'admitted'],
    ['another head', clear, clear, { [ANSWERED_COMMIT]: approved[HEAD_COMMIT].replace(HEAD_COMMIT, ANSWERED_COMMIT) }, 'disclosed'],
    ['another pull', clear, clear, { [HEAD_COMMIT]: approved[HEAD_COMMIT].replace('/pull/12', '/pull/13') }, 'disclosed'],
    ['another digest', clear, clear, acceptedOver(['Untested: macOS', review], 'Chief'), 'disclosed'],
  ]);
});

// new behaviour: card #522, the label-line rule. A saved write-up carrying an unclosed HTML comment takes no approval of
// testing gaps and a published body carrying one is refused for its receipt; bodies naming the Greptile owner skip in a
// collapsed block or a closed comment take no approval, and bodies with a fenced Untested example are refused naming that
// line's place, even under a zero-count approval whose fingerprint matches them. Oracle: the owner's answer.
test('ANTI-REGRESSION: a Herdr merge of testing gaps refuses an unclosed comment, a label line read differently or an owner skip even under a zero-count approval', (t) => {
  const { D, plain, body, acceptedOver, judge } = testingGapsMerge(t);
  const unclosed = `${plain}<!-- trailing\n`;
  const skipped = ['', REVIEW_LINE, '', '<details>', '<summary>Notes</summary>', '', 'Greptile review: skipped by owner', '', '</details>', ''].join('\n');
  const within = (section) => edit(body, `## Review\n${plain}`, `## Review\n${section}`);
  const commentAccepted = acceptedOver([...D, `## Review\n${unclosed}`]);
  const plainAccepted = acceptedOver([...D, `## Review\n${plain}`]);
  const commentSkip = edit(body, D[1], `${D[1]}\n<!-- Greptile review: skipped by owner -->`);
  const fenced = edit(body, D[1], `${D[1]}\n\n\`\`\`\nUntested: example\n\`\`\``);
  judge([
    ['the saved write-up alone carries an unclosed comment', within(unclosed), body, commentAccepted, 'disclosed'],
    // The published-receipt check refuses an unclosed comment before the Review block is read.
    ['the published body alone carries an unclosed comment', body, within(unclosed), commentAccepted,
      `${PRE_APPROVED}publishes nothing: the published body of pull request #12 carries no run-log receipt`],
    ['both bodies carry the code-tier owner skip', within(skipped), within(skipped), acceptedOver([...D, `## Review\n${skipped}`]), 'disclosed'],
    ['both bodies carry the owner skip in a closed comment in Evidence', commentSkip, commentSkip, plainAccepted, 'disclosed'],
    ['both bodies carry a fenced Untested example in Evidence', fenced, fenced, plainAccepted, CONFLICT('Untested', lineOf(fenced, 'Untested: example'))],
  ]);
});

// new behaviour: card #522, written after its code; executed mutation ab proves it (job_522.md lines 380-383).
// A Herdr merge reads the owner's acceptance over both bodies, so a published body whose Untested
// line differs from the saved write-up the acceptance covers is refused, and the same acceptance admits two matching bodies.
test('ANTI-REGRESSION: a Herdr merge of testing gaps refuses a published Untested line that the approval of the saved write-up does not cover', (t) => {
  const { D, plain, body, acceptedOver, judge } = testingGapsMerge(t);
  const approved = acceptedOver([...D, `## Review\n${plain}`]);
  judge([
    ['both bodies matching the approved write-up', body, body, approved, 'admitted'],
    ['a published Untested line edited', body, edit(body, D[1], 'Untested: Windows smoke, follow-up #10'), approved, 'disclosed'],
  ]);
});

// new behaviour: card #393 claim C. Oracle: the owner's answer that the approval follows a rebase when git proves the change
// is identical and it is the same pull request, and card #213's rule that the guard and the verdict read one approval.
// The git stand-in of this case is a real repository whose commits stand in for the fixture's: HEAD_COMMIT is the head, the
// fixture's ANSWERED_COMMIT the earlier head the owner approved and 'a' x 40 fetched main, each mapped to the real commit
// in what git is asked and what it answers. The settings reads stay the fixture's. The gh stand-in answers the one force-push
// read of the pull request, whose earlier head carries an approval naming pull request 12.
// Card #702: a malformed approval status at HEAD does not mask that carried approval, and the refusal names it where the
// carry proves nothing.
test('ANTI-REGRESSION: a Herdr merge accepts a carried deferral approval only for the identical change in the same pull request', (t) => {
  const HOLD = `${PRE_APPROVED}merges nothing while an owner-deferred finding lacks the owner's approval of that review at HEAD`;
  const finding = '- The retry message names no cause; deferred to #214.';
  const deferredSection = (text) => ['', 'Review: tier=code rounds=1 raised=1 fixed=0 dismissed=0 deferred=1', '',
    '<details>', '<summary>Review findings</summary>', '', text, '', '</details>', ''].join('\n');
  const section = deferredSection(finding);
  const deferred = edit(edit(CLEAR, 'Nothing', finding), `## Review\n\n${REVIEW_LINE}\n`, `## Review\n${section}`);
  const replaced = edit(deferred, section, deferredSection('- The cache key ignores the locale; deferred to #215.'));
  const pullUrl = (number) => `https://github.com/acme/widgets/pull/${number}`;
  const approval = (sha, url) => JSON.stringify({ sha, total_count: 1, statuses: [{ context: 'fabraik/owner-deferral', state: 'success', target_url: url,
    description: `Owner approved 1 deferred finding at review ${createHash('sha256').update(`## Review\n${section}`).digest('hex')}` }] });
  const malformed = JSON.stringify({ sha: HEAD_COMMIT, total_count: 1, statuses: [{ context: 'fabraik/owner-deferral', state: 'success',
    target_url: pullUrl(12), description: 'Owner approved 1 deferred findings at review x' }] });
  const refused = `${PRE_APPROVED}publishes nothing: the fabraik/owner-deferral status of ${HEAD_COMMIT} has a malformed description`;

  // This file keeps its own small builder, since importing merge-evidence.test.mjs would run its tests here too.
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'guard-carry-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const realGit = (args, input) => {
    const result = childProcess.spawnSync('git', args, { cwd: base, env: environment, input, encoding: 'utf8' });
    if (result.status !== 0) throw Object.assign(new Error(`Command failed: git ${args.join(' ')}: ${result.stderr.trim()}`), { status: result.status });
    return result.stdout;
  };
  realGit(['init', '-q', '-b', 'main']);
  const stream = [];
  const marks = {};
  const file = (data, mode = '100644') => ({ mode, data: Buffer.from(data) });
  const commit = (name, parent, files) => {
    marks[name] = Object.keys(marks).length + 1;
    const message = Buffer.from(name);
    stream.push(Buffer.from(`commit refs/heads/c-${name}\nmark :${marks[name]}\nauthor T <t@example.com> 1700000000 +0000\ncommitter T <t@example.com> 1700000000 +0000\ndata ${message.length}\n`), message,
      Buffer.from(`\n${parent ? `from :${marks[parent]}\n` : ''}deleteall\n`));
    for (const [path, { mode, data }] of Object.entries(files)) stream.push(Buffer.from(`M ${mode} inline ${path}\ndata ${data.length}\n`), data, Buffer.from('\n'));
  };
  const M0 = { 'README.md': file('readme\n'), 'shared.txt': file('line 1\nline 2\nline 3\n'), 'tool.sh': file('#!/bin/sh\n') };
  const M1 = { ...M0, 'other.txt': file('other\n') };
  // The job's change: a new file, a changed line, a binary file and a mode change.
  const job = (files, feature = 'feature\n') => ({ ...files, 'feature.txt': file(feature), 'shared.txt': file('line 1\njob line 2\nline 3\n'),
    'bin.dat': { mode: '100644', data: Buffer.from([0, 255, 254, 0]) }, 'tool.sh': file('#!/bin/sh\n', '100755') });
  commit('M0', null, M0);
  commit('M1', 'M0', M1);
  commit('A', 'M0', job(M0));
  commit('R1', 'M1', job(M1));
  commit('CODE', 'M1', job(M1, 'feature changed\n'));
  realGit(['fast-import', '--quiet'], Buffer.concat(stream));
  const sha = Object.fromEntries(Object.keys(marks).map((name) => [name, realGit(['rev-parse', `refs/heads/c-${name}`]).trim()]));
  realGit(['update-ref', 'refs/remotes/origin/main', sha.M1]);
  // The real commit each virtual one stands for, per case.
  const stand = (head, approved) => ({ [HEAD_COMMIT]: sha[head], [ANSWERED_COMMIT]: sha[approved], ['a'.repeat(40)]: sha.M1 });
  const gitFor = (head, approved) => {
    const real = stand(head, approved);
    const virtual = Object.fromEntries(Object.entries(real).map(([id, name]) => [name, id]));
    realGit(['update-ref', '--no-deref', 'HEAD', sha[head]]);
    return (args) => {
      if (args[0] === 'remote' || (args[0] === '--no-replace-objects' && args[1] === 'ls-tree')) return CLEAR_SETTINGS_READS.git(args);
      return realGit(args.map((arg) => arg.replace(/\b[0-9a-f]{40}\b/g, (id) => real[id] ?? id))).replace(/\b[0-9a-f]{40}\b/g, (id) => virtual[id] ?? id);
    };
  };
  const forced = (url) => ({ beforeCommit: { oid: ANSWERED_COMMIT, status: { context: { state: 'SUCCESS', targetUrl: url } } } });

  // Each row: its label, the real head and approved commits, the pinned pull request, the saved and published write-ups
  // and the outcome, then where the row needs them the number of the listed pull request and the status reply at HEAD.
  const rows = /** @type {[string, string, string, number, string, string, string, number?, string?][]} */ ([
    ['an identical change in the same pull request', 'R1', 'A', 12, deferred, deferred, 'admitted'],
    ['a different change', 'CODE', 'A', 12, deferred, deferred, 'held'],
    ['a published body whose review differs from the approved one', 'R1', 'A', 12, deferred, replaced, 'held'],
    ['a different pinned pull request at the same head', 'R1', 'A', 13, deferred, deferred, 'held'],
    ['the one open pull request is not the pinned one', 'R1', 'A', 13, deferred, deferred,
      'pull request #12 is not the pinned pull request #13', 12],
    ['a malformed status at HEAD beside an identical change', 'R1', 'A', 12, deferred, deferred, 'admitted', undefined, malformed],
    ['a malformed status at HEAD beside a published body whose review differs', 'R1', 'A', 12, deferred, replaced, refused, undefined, malformed],
  ]);
  const actual = {};
  const expected = {};
  for (const [mark, options] of HERDR_MARKS) {
    for (const [label, head, approved, number, saved, published, outcome, listed = number, atHead] of rows) {
      const cwd = sessionDirectory({ 'body.md': saved }, (remove) => t.after(remove));
      const command = `gh pr merge --squash --delete-branch --match-head-commit ${HEAD_COMMIT} ${number}`;
      const fixture = { pinnedPull: { ...PINNED_PULL, number }, pinnedNumber: number, carryNumber: listed, cwd, pullBody: published,
        statuses: { [ANSWERED_COMMIT]: approval(ANSWERED_COMMIT, pullUrl(12)), ...(atHead && { [HEAD_COMMIT]: atHead }) },
        carryEvents: [forced(pullUrl(12))],
        settingsReads: { git: gitFor(head, approved), exec: CLEAR_SETTINGS_READS.exec } };
      const { reason } = pinnedDelivery(command, fixture, options);
      actual[`${mark}: ${label}`] = reason === '' ? 'admitted' : reason === HOLD ? 'held' : outcome.startsWith('pull request') && reason.includes(outcome) ? outcome : reason;
      expected[`${mark}: ${label}`] = outcome;
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: a Herdr job's direct push to main, under either mark and in that mark's own direct form, publishes only
// the head its review named: the saved write-up of the version the squash was made from carries one `Reviewed commit:`
// line equal to that version, a line naming another commit refuses naming both, and a missing or doubled line refuses
// as naming no single reviewed commit.
test('967 a Herdr direct push to main needs the head its review named', (t) => {
  const reviewed = `Reviewed commit: ${HEAD_COMMIT}\n`;
  const document = edit(CLEAR, 'tier=code', 'tier=document');
  const variants = [
    ['naming the version the squash was made from', document, 'admitted'],
    ['naming another commit', edit(document, reviewed, `Reviewed commit: ${ANSWERED_COMMIT}\n`), `covered ${ANSWERED_COMMIT}`],
    ['without the line', edit(document, reviewed, ''), 'no single'],
    ['with the line doubled', edit(document, reviewed, reviewed + reviewed), 'no single'],
  ];
  const verdict = (reason) => {
    if (reason === '') return 'admitted';
    const covered = /the review covered ([0-9a-f]{40}), not ([0-9a-f]{40})/.exec(reason);
    if (reason.startsWith(PRE_APPROVED) && covered && covered[2] === HEAD_COMMIT) return `covered ${covered[1]}`;
    return reason.startsWith(PRE_APPROVED) && /names no single Reviewed commit/.test(reason) ? 'no single' : reason;
  };
  const marks = /** @type {[string, string, DeliveryMark][]} */ ([
    ['Claude Code coordinated', 'git push origin HEAD:main', { verified: false, coordinated: true }],
    ['Codex Herdr', `git push --no-follow-tags origin ${SQUASH_COMMIT}^{object}:refs/heads/main`, {}],
  ]);
  const actual = {};
  const expected = {};
  for (const [mark, command, options] of marks) {
    for (const [label, body, outcome] of variants) {
      const cwd = sessionDirectory({ 'body.md': body }, (remove) => t.after(remove));
      actual[`${mark}: the saved write-up ${label}`] = verdict(pinnedDelivery(command, { cwd, squash: {}, localHead: SQUASH_COMMIT }, options).reason);
      expected[`${mark}: the saved write-up ${label}`] = outcome;
    }
  }
  assert.deepEqual(actual, expected);
});

// existing behaviour: only the owner removes the show-me-first marker, so a Herdr job's plainly written command that
// clears it, one row per distinct removal action the guard reads, is refused with one message, while adding
// another label stays open and a session without the Herdr mark is not refused this way. A GraphQL body is a spelling
// the guard does not read, so it passes (AGENTS.md guarantee 1). LA_1 is the marker label's node id.
test('ANTI-REGRESSION: a Herdr job never clears the show-me-first marker in its plain forms', (t) => {
  const NEVER = 'a Herdr job never clears the show-me-first marker: the owner removes it';
  const cwd = sessionDirectory({ 'body.md': CLEAR }, (remove) => t.after(remove));
  writeFileSync(join(cwd, 'remove.json'), `${JSON.stringify({ query: 'mutation { removeLabelsFromLabelable(input: { labelableId: "I_7", labelIds: ["LA_1"] }) { clientMutationId } }' })}\n`);
  const marks = [
    ['a coordinated Claude Code job', { verified: false, coordinated: true }],
    ['a Codex Herdr job', {}],
  ];
  const refused = [
    'gh issue edit 7 --remove-label show-me-first',
    'gh api -X DELETE repos/acme/widgets/issues/7/labels/show-me-first',
    'gh label delete show-me-first --yes',
    'gh label edit show-me-first --name shown',
    'gh label edit show-me-first -n shown',
    'gh label edit show-me-first --name=shown',
    'gh api -X DELETE repos/acme/widgets/issues/7/labels',
    "gh api -X PUT repos/acme/widgets/issues/7/labels -f 'labels[]=other'",
    'gh api -X PATCH repos/acme/widgets/labels/show-me-first -f new_name=shown',
    'gh api -X DELETE repos/acme/widgets/labels/show-me-first',
    'node scripts/owner-queue.mjs show-first --card=7 --state=off',
    'node .agents/herdr/fabraik-queue/queue.mjs show-first 7 off --home /tmp/h',
    'node scripts/owner-queue.mjs show-first --card=7 --state=off --head=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa --identity=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    "node .agents/herdr/fabraik-queue/queue.mjs show-first '/srv/widgets#7' off /tmp/t aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb t1 cccccccccccccccccccccccccccccccc --home /tmp/h",
    "node .agents/herdr/fabraik-queue/queue.mjs show-first '/srv/widgets#7' off /tmp/t aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb --home /tmp/h",
    'gh issue edit 7 --remove-label a,show-me-first',
    'gh issue edit 7 --remove-label=show-me-first',
    'gh api --method=DELETE repos/acme/widgets/issues/7/labels/show-me-first',
    'GH_TOKEN=x gh issue edit 7 --remove-label show-me-first',
  ];
  const allowed = [
    'gh issue edit 7 --add-label other',
    'gh api graphql --input remove.json',
  ];
  const outcomes = (pick) => Object.fromEntries(marks.flatMap(([mark, options]) => [...refused, ...allowed].map((command) => [`${mark}: ${command}`, pick(command, options)])));
  assert.deepEqual(
    outcomes((command, options) => pinnedDelivery(command, { cwd }, options).reason),
    outcomes((command) => (refused.includes(command) ? NEVER : '')),
  );
  assert.equal(pinnedDelivery('gh issue edit 7 --remove-label show-me-first', { cwd }, { verified: false }).reason, '', 'a session without the Herdr mark');
});

// new behaviour: only the owner turns on Chief delegation, so a Herdr job's plainly written `delegate on` of the queue
// script, by relative or absolute path, is refused with one message, while the other delegate commands (status, off,
// check, digest) stay open. This is an accident-catcher (AGENTS.md guarantee 1): a spelling the guard does not read is
// a known limit, not a finding.
test('ANTI-REGRESSION: a Herdr job never turns on Chief delegation in its plain forms', (t) => {
  const NEVER = 'a Herdr job never turns on Chief delegation: the owner does';
  const cwd = sessionDirectory({ 'body.md': CLEAR }, (remove) => t.after(remove));
  const marks = [
    ['a coordinated Claude Code job', { verified: false, coordinated: true }],
    ['a Codex Herdr job', {}],
  ];
  const queue = '.agents/herdr/fabraik-queue/queue.mjs';
  const absolute = `/home/owner/project/${queue}`;
  const refused = [
    `node ${queue} delegate on t3 2026-12-15T07:00:00Z --home /tmp/h`,
    `node ${absolute} delegate on t3 2026-12-15T07:00:00Z --home /tmp/h`,
  ];
  const allowed = [queue, absolute].flatMap((path) => [
    `node ${path} delegate status --home /tmp/h`,
    `node ${path} delegate off --home /tmp/h`,
    `node ${path} delegate check t1 --home /tmp/h`,
    `node ${path} delegate digest --home /tmp/h`,
  ]);
  const outcomes = (pick) => Object.fromEntries(marks.flatMap(([mark, options]) => [...refused, ...allowed].map((command) => [`${mark}: ${command}`, pick(command, options)])));
  assert.deepEqual(
    outcomes((command, options) => pinnedDelivery(command, { cwd }, options).reason),
    outcomes((command) => (refused.includes(command) ? NEVER : '')),
  );
});

// new behaviour: only the owner approves a job's deferred findings, so a Herdr job's plainly written write of the commit
// status `fabraik/owner-deferral`, through each field flag and in any letter case, and its `approve-deferral` command,
// are refused with one message, while a status of another context stays open and a session without the Herdr mark,
// such as the coordinator relaying the owner's answer, is not refused this way. The expected outcomes come from card
// #213's acceptance criterion 2: a job's own attempt to give the approval is refused.
test('ANTI-REGRESSION: a Herdr job never writes its own deferral approval in its plain forms', (t) => {
  const NEVER = 'a Herdr job never approves its own deferred findings: the owner does';
  const cwd = sessionDirectory({ 'body.md': CLEAR }, (remove) => t.after(remove));
  const statuses = `repos/acme/widgets/statuses/${HEAD_COMMIT}`;
  const description = `'description=Owner approved 1 deferred finding at review ${'a'.repeat(64)}'`;
  const marks = [
    ['a coordinated Claude Code job', { verified: false, coordinated: true }],
    ['a Codex Herdr job', {}],
  ];
  const refused = [
    `gh api ${statuses} -f state=success -f context=fabraik/owner-deferral -f ${description}`,
    `gh api ${statuses} -F state=success -F context=fabraik/owner-deferral -F ${description}`,
    `gh api ${statuses} --field state=success --field context=fabraik/owner-deferral --field ${description}`,
    `gh api ${statuses} --raw-field state=success --raw-field context=fabraik/owner-deferral --raw-field ${description}`,
    `gh api ${statuses} -f state=success -f context=FABRAIK/OWNER-DEFERRAL -f ${description}`,
    `gh api ${statuses} -f state=success -f context=Fabraik/Owner-Deferral -f ${description}`,
    `node scripts/owner-queue.mjs approve-deferral --card=7 --head=${HEAD_COMMIT} --review=${'a'.repeat(64)}`,
    `node scripts/owner-queue.mjs approve-deferral --kind=testing-gaps --shown='Untested: one line' --card=7 --head=${HEAD_COMMIT} --review=${'a'.repeat(64)}`,
    // new behaviour: a method other than GET still writes the status.
    `gh api -X POST ${statuses} -f context=fabraik/owner-deferral`,
  ];
  const allowed = [
    `gh api ${statuses} -f state=success -f context=ci/tests -f 'description=All tests passed'`,
    // new behaviour: the refusal reads the command only where the segment runs the script, never where it is mere text
    // (AGENTS.md guarantee 1: a refusal that refuses more than its guarantee needs is a finding).
    'echo scripts/owner-queue.mjs approve-deferral 213',
    // new behaviour: the script runs only where it is the segment's first word or directly follows `node`, so a node
    // option such as `--check`, which runs nothing, leaves the command open (AGENTS.md guarantee 1).
    'node --check scripts/owner-queue.mjs approve-deferral 213',
    // new behaviour: a path to the script that a grep only names runs nothing, so the mention stays open (AGENTS.md
    // guarantee 1).
    'grep approve-deferral scripts/owner-queue.mjs',
    // new behaviour: with the GET method the fields are query parameters, so the call only reads the statuses
    // (AGENTS.md guarantee 1).
    `gh api -X GET ${statuses} -f context=fabraik/owner-deferral`,
    `gh api --method get ${statuses} -f context=fabraik/owner-deferral`,
  ];
  const outcomes = (pick) => Object.fromEntries(marks.flatMap(([mark, options]) => [...refused, ...allowed].map((command) => [`${mark}: ${command}`, pick(command, options)])));
  assert.deepEqual(
    outcomes((command, options) => pinnedDelivery(command, { cwd }, options).reason),
    outcomes((command) => (refused.includes(command) ? NEVER : '')),
  );
  assert.deepEqual(
    Object.fromEntries(refused.map((command) => [command, pinnedDelivery(command, { cwd }, { verified: false }).reason])),
    Object.fromEntries(refused.map((command) => [command, ''])),
    'a session without the Herdr mark',
  );
});

// new behaviour: a home's Codex caller whose identity proof failed, its terminal unreadable, its launch proof failed or
// its child unproven, meets the restricted floor rather than a wall that refuses every command. Its reads, a claim
// `--check` and a startup `--preflight-only` run; its publish, claim, startup and every branch mutation, `switch main`,
// branch deletion and renaming, a fast-forward or aborted merge and `git worktree add` included, are refused naming the
// failed proof; its owner-only commands keep their own reasons (AGENTS.md guarantee 1). The expected outcomes come from
// card #460's acceptance criteria 2 and 4: read-only inspection runs, and push, merge, publish, claim, start and branch
// mutations are refused.
test('460 ANTI-REGRESSION: a home Codex caller whose identity proof failed meets the restricted floor: its reads run, and its publish, claim, startup, branch mutations and owner-only commands are refused', () => {
  const FAILED = 'the caller failed its identity proof';
  const floor = { runUnavailable: FAILED, herdrTerminal: true, homeCodex: { refusal: FAILED, worktree: '' } };
  const AT_FLOOR = 'refused at the floor, naming the failed proof';
  const rows = [
    ...['git status --short', 'git log -1', 'git diff', 'git branch', 'git branch --list', 'git worktree list',
      'git branch --format "%(refname:short)"', 'git branch --sort=-committerdate', 'git branch --sort -committerdate',
      'git branch --column', 'git branch --column=always',
      'node scripts/board-claim.mjs 7 --project fixture --intake intake.md --check',
      'node scripts/resume-start.mjs --home-job fixture 7 codex --preflight-only'].map((command) => [command, '']),
    ...[PUSH, CREATE, 'gh pr ready 7', `gh pr merge --squash --delete-branch --match-head-commit ${HEAD_COMMIT} 7`,
      'node scripts/board-claim.mjs 7 --project fixture --intake intake.md --runtime Codex',
      'node scripts/resume-start.mjs --home-job fixture 7 codex',
      'node scripts/resume-start.mjs --repo-job 7 codex 0123456789abcdef0123456789abcdef01234567',
      'git commit -m x', 'git switch -c x', 'git switch main', 'git branch -D x', 'git branch -m a b',
      'git merge --ff-only origin/main', 'git merge --abort', 'git rebase main', 'git worktree add ../w -b x',
      'git worktree add ../w job/7', 'git pull', 'git pull --ff-only', 'git reset --hard', 'git reset --hard origin/main',
      'git reset HEAD~1', 'git clean -fd', 'git branch --format "%(refname:short)" topic',
      'git branch -f --column topic', 'git branch --column -f topic', 'git clean -fi', 'git clean -f -en',
      'git clean -f --exclude=n', 'git clean -f -- -n',
      'git clean -n -f --no-dry-run', 'git clean -fn --no-dry-r', 'git clean -f -e -n',
      'git clean -f --exclude -n', 'git clean -n', 'git clean -nd', 'git clean -fdn', 'git clean --dry-run',
      'git clean -n -i', "git clean -n -f '--no-dry-run'", 'git clean -n -e .env',
      'git clean -n --exclude=.env'].map((command) => [command, AT_FLOOR]),
    [`node scripts/settings.mjs approve-settings --pull=12 --head=${HEAD_COMMIT} --base=${'b'.repeat(64)}`, 'a Herdr job never approves its own settings change: the owner does'],
    ['gh issue edit 7 --remove-label show-me-first', 'a Herdr job never clears the show-me-first marker: the owner removes it'],
    [`node scripts/owner-queue.mjs approve-deferral --card=7 --head=${HEAD_COMMIT} --review=${'a'.repeat(64)}`, 'a Herdr job never approves its own deferred findings: the owner does'],
    ['node .agents/herdr/fabraik-queue/queue.mjs delegate on t3 2026-12-15T07:00:00Z --home /tmp/h', 'a Herdr job never turns on Chief delegation: the owner does'],
  ];
  const verdict = (reason) => (reason.startsWith(FAILED) ? AT_FLOOR : reason);
  assert.deepEqual(
    Object.fromEntries(rows.map(([command]) => [command, verdict(blockReason(command, undefined, floor))])),
    Object.fromEntries(rows),
  );
});

// A real repository for the settings hold: fetched main holds `MAIN_SETTINGS` and the job base's `scripts/lib/runtimes.mjs`;
// `tier2` changes the settings file by a Tier 2 tightening (planApproval on), and `earlier` and `held` each by a Tier 4
// add-on (greptile on), as two commits; the checkout is on job/7 at `tier2`, and `heldCheckout` is a second worktree at
// `held`. `run(folder)` runs real git there, reads as the guard's injected runners take them.
const MAIN_SETTINGS = '{"version":1,"waitForOwner":"when-needed"}';
function settingsHoldRepository(t) {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'settings-hold-')));
  const heldCheckout = realpathSync.native(mkdtempSync(join(tmpdir(), 'settings-hold-worktree-')));
  t.after(() => {
    rmSync(heldCheckout, { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
  });
  const run = (cwd) => (args) => childProcess.execFileSync('git', args, { cwd, encoding: 'utf8', env: gitEnvironment(), stdio: ['ignore', 'pipe', 'pipe'] });
  const git = (...args) => run(folder)(['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args]).trim();
  const settingsFile = join(folder, '.agents', 'factory-settings.json');
  git('init', '-q', '-b', 'main');
  git('remote', 'add', 'origin', ORIGIN_URL);
  mkdirSync(join(folder, '.agents'));
  mkdirSync(join(folder, 'scripts', 'lib'), { recursive: true });
  writeFileSync(settingsFile, MAIN_SETTINGS);
  writeFileSync(join(folder, 'scripts', 'lib', 'runtimes.mjs'), readFileSync(new URL('./runtimes.mjs', import.meta.url)));
  git('add', '.');
  git('commit', '-q', '-m', 'main');
  const main = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', main);
  const commitOn = (settings, note) => {
    git('checkout', '-q', '--detach', main);
    writeFileSync(settingsFile, settings);
    writeFileSync(join(folder, 'note.txt'), note);
    git('add', '.');
    git('commit', '-q', '-m', note);
    return git('rev-parse', 'HEAD');
  };
  const greptile = JSON.stringify({ version: 1, waitForOwner: 'when-needed', greptile: true });
  const tier2 = commitOn(JSON.stringify({ version: 1, waitForOwner: 'when-needed', planApproval: true }), 'tier 2');
  const earlier = commitOn(greptile, 'earlier');
  const held = commitOn(greptile, 'held');
  git('checkout', '-q', '-b', 'job/7', tier2);
  git('worktree', 'add', '-q', '--detach', heldCheckout, held);
  const blob = (text) => childProcess.execFileSync('git', ['hash-object', '--stdin'], { cwd: folder, input: text, encoding: 'utf8', env: gitEnvironment() }).trim();
  return { folder, heldCheckout, run, tier2, earlier, held, blob, mainBlob: (path) => git('rev-parse', `refs/remotes/origin/main:${path}`) };
}

// A gh double for the settings hold in acme/widgets: pull request 12, also the current branch's, at head `target`, and
// the commit statuses `statuses` holds by sha, none for any other. `selected` is the repository gh selects where no
// repository is named, acme/widgets unless given: its pull request 12 is the one `pr view` answers, and an unscoped
// `repo view` answers it, while a `repo view` naming origin's URL answers acme/widgets. `host` is the GitHub host of the
// pull request gh selects, github.com, origin's, unless given.
const settingsHoldGh = (target, statuses, selected = 'acme/widgets', host = 'github.com') => (args) => {
  if (args[0] === 'repo' && args[1] === 'view') {
    const repository = args.includes(ORIGIN_URL) ? 'acme/widgets' : selected;
    return JSON.stringify({ id: repository.toLowerCase() === 'acme/widgets' ? ORIGIN_ID : 'R_other', nameWithOwner: repository, defaultBranchRef: { name: 'main' } });
  }
  if (args[0] === 'pr' && args[1] === 'view' && args.includes('--json')) {
    const fields = args[args.indexOf('--json') + 1].split(',');
    const selectors = args.slice(2).filter((word, at, words) => !word.startsWith('-') && words[at - 1] !== '--json');
    const pull = { number: 12, headRefOid: target, baseRefName: 'main', isCrossRepository: false, state: 'OPEN', headRefName: 'job/7', isDraft: false,
      headRepository: { id: ORIGIN_ID }, url: `https://${host}/${selected}/pull/12` };
    if (selectors.length === 0 || (selectors.length === 1 && selectors[0] === '12')) {
      return JSON.stringify(Object.fromEntries(fields.filter((field) => field in pull).map((field) => [field, pull[field]])));
    }
  }
  const status = /^repos\/acme\/widgets\/commits\/([0-9a-f]{40})\/status\?per_page=100$/.exec(args[1] ?? '');
  if (args[0] === 'api' && status) return statuses[status[1]] ?? JSON.stringify({ sha: status[1], total_count: 0, statuses: [] });
  throw new Error(`unexpected read: gh ${args.join(' ')}`);
};

// new behaviour: in every session, an ordinary one, a plain run and both Herdr marks, `gh pr ready` (not `--undo`) and
// `gh pr merge` refuse while the pull request they target, judged at the head GitHub reports for it, holds a settings
// change past Tier 2 that no owner approval covers, and a merge of an approved change refuses unless it carries
// `--match-head-commit <that head>`. The approval is the commit status fabraik/owner-settings at that head naming the
// policy: the SHA-256 of the repository, fetched main's settings blob id and its runtimes.mjs blob id, one per line, so
// an approval at an earlier head, or under another main settings file or classifier, covers nothing. A ready of a Tier 2
// target, a merge of one or of an approved change pinned to its head, and `--undo` are admitted, an unpinned merge of
// either refuses as unpinned as every merge does, and the local HEAD, a Tier 2 commit for the ordinary session and the
// plain run, never stands in for the target. The expected outcomes come from card #275's acceptance criteria 2
// and 3 and the tier table at the job base (Tier 2 tightens planApproval; greptile is Tier 4). A refusal reads as
// `unpinned` where it names --match-head-commit, as `held` where it names settings, and otherwise as itself.
// new behaviour: gh pr ready's --undo is a boolean flag, whose last value wins and whose `=` value gh reads as true or
// false, so in every session a ready of a held draft whose final --undo is false marks it ready and is held, and one
// whose final --undo is true takes it back to draft and is admitted. The expected outcomes come from review finding 3 of
// card #275's pass 2, gh's ready command (https://github.com/cli/cli/blob/trunk/pkg/cmd/pr/ready/ready.go), which
// declares --undo with BoolVar, and pflag's boolean value (https://github.com/spf13/pflag/blob/master/bool.go), which
// parses each value with strconv.ParseBool and keeps the last.
test('ANTI-REGRESSION: every session marks ready and merges nothing while the pull request it targets holds an unapproved settings change past Tier 2', (t) => {
  const repo = settingsHoldRepository(t);
  const policy = ({ settings = repo.mainBlob('.agents/factory-settings.json'), classifier = repo.mainBlob('scripts/lib/runtimes.mjs') } = {}) =>
    createHash('sha256').update(`acme/widgets\n${settings}\n${classifier}`).digest('hex');
  const approval = (sha, named) => JSON.stringify({ sha, total_count: 1, statuses: [
    { context: 'fabraik/owner-settings', state: 'success', target_url: null, description: `Owner approved settings change at policy ${named}` },
  ] });
  const current = policy();
  const verdict = (reason) => {
    if (reason === '') return 'admitted';
    if (/cannot be judged|unexpected read/.test(reason)) return reason;
    if (reason.includes('--match-head-commit')) return 'unpinned';
    return /\bsettings\b/.test(reason) ? 'held' : reason;
  };
  const ready = 'gh pr ready 12';
  const unpinned = 'gh pr merge --squash 12';
  const pinned = (head) => `gh pr merge --squash --delete-branch --match-head-commit ${head} 12`;
  // Each case: its label, the target head, its statuses, and the outcome of a ready, a pinned merge and an unpinned merge.
  const cases = /** @type {[string, string, Record<string, string>, string, string, string][]} */ ([
    ['a held target with no approval', repo.held, {}, 'held', 'held', 'held'],
    ['a held target approved at its head under the current policy', repo.held, { [repo.held]: approval(repo.held, current) }, 'admitted', 'admitted', 'unpinned'],
    ['a held target approved only at an earlier head', repo.held, { [repo.earlier]: approval(repo.earlier, current) }, 'held', 'held', 'held'],
    ["a held target approved under another main's settings", repo.held, { [repo.held]: approval(repo.held, policy({ settings: repo.blob('{"version":1,"waitForOwner":"always"}') })) }, 'held', 'held', 'held'],
    ["a held target approved under another main's classifier", repo.held, { [repo.held]: approval(repo.held, policy({ classifier: repo.blob('export const settingsChangeTiers = () => [];\n') })) }, 'held', 'held', 'held'],
    ['a Tier 2 target', repo.tier2, {}, 'admitted', 'admitted', 'unpinned'],
  ]);
  const undo = ['gh pr ready 12 --undo', 'gh pr ready --undo 12'];
  // new behaviour: each ready of a held draft with its final --undo value, and its outcome.
  const undoValues = /** @type {[string, string][]} */ ([
    ['gh pr ready --undo --undo=false 12', 'held'],
    ['gh pr ready --undo=false 12', 'held'],
    ['gh pr ready --undo=true 12', 'admitted'],
    ['gh pr ready --undo=false --undo 12', 'admitted'],
  ]);
  // A Herdr job's saved write-up and published body name the target as their reviewed commit.
  const reviewed = (head) => edit(CLEAR, `Reviewed commit: ${HEAD_COMMIT}`, `Reviewed commit: ${head}`);
  const herdrSession = sessionDirectory({}, (remove) => t.after(remove));
  for (const head of [repo.tier2, repo.earlier, repo.held]) {
    mkdirSync(join(herdrSession, `.claude/worklog/job_7-review-${head}`), { recursive: true });
    writeFileSync(join(herdrSession, `.claude/worklog/job_7-review-${head}/body.md`), reviewed(head));
  }
  const ordinary = (command, target, statuses, local = repo.folder) => blockReason(command, { ...inJob, cwd: local },
    /** @type {object} */ ({ publication: { git: repo.run(local), exec: settingsHoldGh(target, statuses) } }));
  const preApproved = (mark, herdr) => (command, target, statuses) => {
    const reads = { git: repo.run(repo.folder), exec: settingsHoldGh(target, statuses) };
    const fixture = herdr
      ? { cwd: herdrSession, localHead: target, pullBody: reviewed(target), pinnedPull: { ...PINNED_PULL, headRefOid: target, isDraft: command.startsWith('gh pr ready') } }
      : { localHead: repo.tier2 };
    return pinnedDelivery(command, { ...fixture, pullRequest: { headRefOid: target }, settingsReads: reads }, mark, { options: { publication: reads } }).reason;
  };
  const sessions = /** @type {[string, (command: string, target: string, statuses: Record<string, string>) => string, boolean][]} */ ([
    ['an ordinary session', ordinary, false],
    ['a plain run', preApproved({ verified: false }, false), false],
    ...HERDR_MARKS.map(([mark, options]) => /** @type {[string, (command: string, target: string, statuses: Record<string, string>) => string, boolean]} */ ([mark, preApproved(options, true), true])),
  ]);
  const actual = {};
  const expected = {};
  for (const [session, decide, herdr] of sessions) {
    for (const [label, target, statuses, readyOutcome, pinnedOutcome, unpinnedOutcome] of cases) {
      const rows = [[ready, readyOutcome], [pinned(target), pinnedOutcome], ...herdr ? [] : [[unpinned, unpinnedOutcome]]];
      for (const [command, outcome] of rows) {
        actual[`${session}, ${label}: ${command}`] = verdict(decide(command, target, statuses));
        expected[`${session}, ${label}: ${command}`] = outcome;
      }
    }
    for (const command of undo) {
      actual[`${session}, a held target with no approval: ${command}`] = verdict(decide(command, repo.held, {}));
      expected[`${session}, a held target with no approval: ${command}`] = 'admitted';
    }
    for (const [command, outcome] of undoValues) {
      actual[`${session}, a held draft with no approval: ${command}`] = verdict(decide(command, repo.held, {}));
      expected[`${session}, a held draft with no approval: ${command}`] = outcome;
    }
  }
  // The ordinary session names the current branch's pull request by no selector, and its local HEAD is held while the
  // target is a Tier 2 change.
  for (const [command, outcome] of [['gh pr ready', 'held'], ['gh pr merge --squash', 'held']]) {
    actual[`an ordinary session, the current branch's held pull request: ${command}`] = verdict(ordinary(command, repo.held, {}));
    expected[`an ordinary session, the current branch's held pull request: ${command}`] = outcome;
  }
  for (const [command, outcome] of [[ready, 'admitted'], [unpinned, 'unpinned']]) {
    actual[`an ordinary session, a held local HEAD and a Tier 2 target: ${command}`] = verdict(ordinary(command, repo.tier2, {}, repo.heldCheckout));
    expected[`an ordinary session, a held local HEAD and a Tier 2 target: ${command}`] = outcome;
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: in an ordinary session and a plain run, a merge of a held target the owner approved is admitted only when
// it carries `--match-head-commit` with the head GitHub reports for the target, so a pin to another commit refuses as
// unpinned, and `gh pr ready` and `gh pr merge` of a pull request the guard cannot read, here a gh double whose `pr view`
// fails, refuse as unreadable. The expected outcomes come from card #275's acceptance criteria 2 and 3 and the plan's
// "Design". A refusal reads as `unpinned` where it names --match-head-commit and `unreadable` where it says it cannot read.
test('ANTI-REGRESSION: a merge pinned to another head, and a ready or merge of a pull request the guard cannot read, is refused', (t) => {
  const repo = settingsHoldRepository(t);
  const policy = createHash('sha256').update(`acme/widgets\n${repo.mainBlob('.agents/factory-settings.json')}\n${repo.mainBlob('scripts/lib/runtimes.mjs')}`).digest('hex');
  const approved = { [repo.held]: JSON.stringify({ sha: repo.held, total_count: 1, statuses: [
    { context: 'fabraik/owner-settings', state: 'success', target_url: null, description: `Owner approved settings change at policy ${policy}` },
  ] }) };
  const unreadableGh = (args) => {
    if (args[0] === 'pr' && args[1] === 'view') throw new Error('gh: pull request not found');
    return settingsHoldGh(repo.held, approved)(args);
  };
  const verdict = (reason) => {
    if (reason === '') return 'admitted';
    if (reason.includes('--match-head-commit')) return 'unpinned';
    return /cannot read/.test(reason) ? 'unreadable' : reason;
  };
  const sessions = /** @type {[string, (command: string, exec: (args: string[]) => string) => string][]} */ ([
    ['an ordinary session', (command, exec) => blockReason(command, { ...inJob, cwd: repo.folder },
      /** @type {object} */ ({ publication: { git: repo.run(repo.folder), exec } }))],
    ['a plain run', (command, exec) => {
      const reads = { git: repo.run(repo.folder), exec };
      return pinnedDelivery(command, { localHead: repo.tier2, pullRequest: { headRefOid: repo.held }, settingsReads: reads }, { verified: false }, { options: { publication: reads } }).reason;
    }],
  ]);
  const anotherHead = 'f'.repeat(40);
  const merge = (head) => `gh pr merge --squash --match-head-commit ${head} 12`;
  const actual = {};
  const expected = {};
  for (const [session, decide] of sessions) {
    const readable = settingsHoldGh(repo.held, approved);
    const rows = /** @type {[string, (args: string[]) => string, string][]} */ ([
      [merge(repo.held), readable, 'admitted'],
      [merge(anotherHead), readable, 'unpinned'],
      ['gh pr ready 12', unreadableGh, 'unreadable'],
      [merge(repo.held), unreadableGh, 'unreadable'],
    ]);
    for (const [command, exec, outcome] of rows) {
      const label = `${session}, ${exec === readable ? 'readable' : 'unreadable'}: ${command}`;
      actual[label] = verdict(decide(command, exec));
      expected[label] = outcome;
    }
  }
  assert.deepEqual(actual, expected);
});

// The settings approval of `repo`'s held head under its current policy, as the commit statuses settingsHoldGh takes.
const settingsApproved = (repo) => {
  const policy = createHash('sha256').update(`acme/widgets\n${repo.mainBlob('.agents/factory-settings.json')}\n${repo.mainBlob('scripts/lib/runtimes.mjs')}`).digest('hex');
  return { [repo.held]: JSON.stringify({ sha: repo.held, total_count: 1, statuses: [
    { context: 'fabraik/owner-settings', state: 'success', target_url: null, description: `Owner approved settings change at policy ${policy}` },
  ] }) };
};

// The ordinary session and the plain run deciding `command` with the settings hold's reads `git` and `exec` of `repo`,
// the plain run's own pull request at `target`.
const settingsSessions = (repo) => /** @type {[string, (command: string, target: string, exec: (args: string[]) => string, git?: (args: string[]) => string) => string][]} */ ([
  ['an ordinary session', (command, target, exec, git = repo.run(repo.folder)) => blockReason(command, { ...inJob, cwd: repo.folder },
    /** @type {object} */ ({ publication: { git, exec } }))],
  ['a plain run', (command, target, exec, git = repo.run(repo.folder)) => {
    const reads = { git, exec };
    return pinnedDelivery(command, { localHead: repo.tier2, pullRequest: { headRefOid: target }, settingsReads: reads }, { verified: false }, { options: { publication: reads } }).reason;
  }],
]);

// new behaviour: the settings policy binds the repository whose fetched origin/main gives the settings file and the
// classifier, and gh picks the pull request a bare number names from its own default repository, which a `gh repo
// set-default` or a second remote can make another one. So an ordinary session's ready or merge refuses, with one fixed
// line that quotes nothing from the reply, where the pull request gh selects lives in another repository than origin's,
// even when that pull request's head is a Tier 2 change or an approved held change of origin's; the same pull request in
// origin, named in any letter case as GitHub names repositories, is admitted. The expected outcomes come from review
// finding A of card #275 (round 1) and acceptance criterion 2. An outcome reads `admitted` or `refused`, and a refusal
// caused by a read the double does not answer reads as itself.
// new behaviour: a repository is its host as well as its owner and name, so a pull request gh selects at
// https://github.example/acme/widgets, on another GitHub host than origin's github.com/acme/widgets, is refused with the
// same fixed line. The expected outcomes come from review finding 3 of card #275 (repair pass 1) and gh's own repository
// form, `-R, --repo [HOST/]OWNER/REPO` in `gh help pr merge`.
test('ANTI-REGRESSION: a ready or merge refuses with a fixed line where the pull request gh selects lives outside the repository whose fetched main gives the settings policy', (t) => {
  const repo = settingsHoldRepository(t);
  const approved = settingsApproved(repo);
  const decide = (command, target, selected, host) => blockReason(command, { ...inJob, cwd: repo.folder },
    /** @type {object} */ ({ publication: { git: repo.run(repo.folder), exec: settingsHoldGh(target, approved, selected, host) } }));
  const rows = /** @type {[string, string, string, string | undefined, string][]} */ ([
    ['gh pr ready 12', repo.tier2, 'other/widgets', undefined, 'refused'],
    ['gh pr ready', repo.tier2, 'other/widgets', undefined, 'refused'],
    [`gh pr merge --squash --match-head-commit ${repo.tier2} 12`, repo.tier2, 'other/widgets', undefined, 'refused'],
    [`gh pr merge --squash --match-head-commit ${repo.held} 12`, repo.held, 'other/widgets', undefined, 'refused'],
    ['gh pr ready 12', repo.tier2, 'acme/widgets', 'github.example', 'refused'],
    [`gh pr merge --squash --match-head-commit ${repo.held} 12`, repo.held, 'acme/widgets', 'github.example', 'refused'],
    ['gh pr ready 12', repo.tier2, 'acme/widgets', undefined, 'admitted'],
    ['gh pr ready 12', repo.tier2, 'ACME/Widgets', undefined, 'admitted'],
    [`gh pr merge --squash --match-head-commit ${repo.held} 12`, repo.held, 'acme/widgets', undefined, 'admitted'],
  ]);
  const actual = {};
  const expected = {};
  const refusals = new Set();
  for (const [command, target, selected, host, outcome] of rows) {
    const reason = decide(command, target, selected, host);
    if (reason !== '') refusals.add(reason);
    const label = `gh selects ${host === undefined ? '' : `${host}/`}${selected}, ${target === repo.held ? 'an approved held head' : 'a Tier 2 head'}: ${command}`;
    actual[label] = reason === '' ? 'admitted' : /unexpected read/.test(reason) ? reason : 'refused';
    expected[label] = outcome;
  }
  // new behaviour: DNS host names are case-insensitive (RFC 4343) and gh reports the pull request URL host in lower case,
  // so an origin whose fetch URL spells the host in mixed case names the same repository, and the same ready and pinned
  // merge are admitted, never refused with the fixed other-repository line.
  for (const mixedCase of ['https://GitHub.com/acme/widgets.git', 'git@GitHub.com:acme/widgets.git']) {
    repo.run(repo.folder)(['remote', 'set-url', 'origin', mixedCase]);
    for (const [command, target] of [['gh pr ready 12', repo.tier2], [`gh pr merge --squash --match-head-commit ${repo.held} 12`, repo.held]]) {
      const reason = decide(command, target, 'acme/widgets', undefined);
      const label = `origin ${mixedCase}, gh selects acme/widgets: ${command}`;
      actual[label] = reason === '' ? 'admitted' : reason;
      expected[label] = 'admitted';
    }
  }
  assert.deepEqual(actual, expected);
  assert.equal(refusals.size, 1, `one fixed refusal line: ${[...refusals].join(' | ')}`);
  assert.doesNotMatch([...refusals][0], /other\/widgets|github\.example/i, 'the refusal quotes nothing from the reply');
});

// new behaviour: `gh pr merge --disable-auto` is held like any merge while the pull request it targets holds a settings
// change past Tier 2 that no owner approval covers, in an ordinary session or a plain run, and is refused as unreadable
// where its settings verdict cannot be judged (fetched main unreadable), exactly as a merge of the same targets is; the
// owner cancels such an auto-merge on GitHub. An unpinned --disable-auto of a Tier 2 target is refused as unpinned, as
// every merge is, and the repository guard still refuses a --disable-auto aimed at another repository. The expected
// outcomes come from the owner's answer after repair pass 1 of card #275, which dropped the round 1 exemption so a
// cancellation is held like any merge, and his answer after pass 2 requiring every merge pinned. An outcome reads `held`
// where the refusal names settings, `unreadable` where it says it cannot judge or read, `other repository` where it names
// --repo, `unpinned` where it names --match-head-commit, and otherwise as itself.
test('ANTI-REGRESSION: gh pr merge --disable-auto is held like any merge while a settings change past Tier 2 waits, and the repository guard still judges it', (t) => {
  const repo = settingsHoldRepository(t);
  const unjudgeable = (args) => {
    if (args.includes('refs/remotes/origin/main^{commit}')) throw new Error('fatal: needed a single revision');
    return repo.run(repo.folder)(args);
  };
  const verdict = (reason) => {
    if (reason === '') return 'admitted';
    if (/cannot be judged|cannot read/.test(reason)) return 'unreadable';
    if (/(?:^|\s)(?:-R|--repo)\b|another repository|only on this repository/.test(reason)) return 'other repository';
    if (reason.includes('--match-head-commit')) return 'unpinned';
    return /\bsettings\b/.test(reason) ? 'held' : reason;
  };
  const rows = /** @type {[string, string, ((args: string[]) => string) | undefined, string, string][]} */ ([
    ['gh pr merge --disable-auto 12', repo.held, undefined, 'a held target', 'held'],
    ['gh pr merge 12 --disable-auto', repo.held, undefined, 'a held target', 'held'],
    ['gh pr merge --disable-auto', repo.held, undefined, "the current branch's held target", 'held'],
    ['gh pr merge --disable-auto 12', repo.held, unjudgeable, 'an unjudgeable target', 'unreadable'],
    ['gh pr merge --disable-auto 12', repo.tier2, undefined, 'a Tier 2 target', 'unpinned'],
    ['gh pr merge --squash 12', repo.held, undefined, 'a held target', 'held'],
    ['gh pr merge --squash 12', repo.held, unjudgeable, 'an unjudgeable target', 'unreadable'],
    ['gh pr merge --disable-auto --repo other/thing 12', repo.held, undefined, 'a held target', 'other repository'],
  ]);
  const actual = {};
  const expected = {};
  for (const [session, decide] of settingsSessions(repo)) {
    for (const [command, target, git, label, outcome] of rows) {
      actual[`${session}, ${label}: ${command}`] = verdict(decide(command, target, settingsHoldGh(target, {}), git));
      expected[`${session}, ${label}: ${command}`] = outcome;
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: GitHub's auto-merge merges whatever head the pull request has once its checks pass, so a later push
// would ride a merge armed on a judged head. So in an ordinary session and a plain run `gh pr merge --auto` is refused
// unless it carries `--match-head-commit` with the head GitHub reports for the pull request it targets, in either
// spelling, whatever that pull request's settings change: none, a Tier 2 change, or an approved held one; a pin to
// another head is refused too. The expected outcomes come from review finding F of card #275 (round 1) and the owner's
// answer requiring every auto-merge pinned to the judged commit. A refusal reads as `unpinned` where it names
// --match-head-commit, and otherwise as itself.
// new behaviour: --auto and --match-head-commit count only as gh reads them, so `--auto=false` arms nothing, a word that
// is the value of a value-taking option such as --subject is that option's text, never --auto or a pin, and a real
// --auto whose only pin is such a value is refused as unpinned. The expected outcomes come from review
// finding 1 of card #275 (repair pass 1) and gh's own option table, `gh help pr merge`: `--auto[=true|false]`,
// `-t, --subject text` and `--match-head-commit SHA`, the table PULL_VALUE_FLAGS in unsafe-git.mjs keeps.
// new behaviour: on a branch whose merge queue is required, gh can arm a merge without --auto while checks are pending,
// so a merge without --auto is refused as unpinned too, a pull request with no settings change included, an `--auto=false`
// and a --subject whose value is `--auto` among them, and the same merge pinned to the head GitHub reports is admitted.
// The expected outcomes come from review finding 2 of card #275's pass 2, gh's own merge manual
// (https://cli.github.com/manual/gh_pr_merge), and the owner's answer after pass 2 requiring every merge pinned.
test('ANTI-REGRESSION: every auto-merge is refused unless pinned to the head GitHub reports for the pull request it targets, whatever its settings change', (t) => {
  const repo = settingsHoldRepository(t);
  const approved = settingsApproved(repo);
  const main = repo.run(repo.folder)(['rev-parse', 'refs/remotes/origin/main']).trim();
  const another = 'f'.repeat(40);
  const verdict = (reason) => (reason === '' ? 'admitted' : reason.includes('--match-head-commit') ? 'unpinned' : reason);
  const rows = /** @type {[string, string, string, string][]} */ ([
    ['no settings change', main, 'gh pr merge --auto --squash 12', 'unpinned'],
    ['no settings change', main, 'gh pr merge --auto --squash', 'unpinned'],
    ['no settings change', main, `gh pr merge --auto --squash --match-head-commit ${main} 12`, 'admitted'],
    ['no settings change', main, 'gh pr merge --squash 12', 'unpinned'],
    ['no settings change', main, `gh pr merge --squash --match-head-commit ${main} 12`, 'admitted'],
    ['no settings change', main, 'gh pr merge --auto=false --squash 12', 'unpinned'],
    ['no settings change', main, 'gh pr merge --squash --subject --auto 12', 'unpinned'],
    ['no settings change', main, 'gh pr merge --auto --squash --subject --match-head-commit 12', 'unpinned'],
    ['no settings change', main, `gh pr merge --auto --squash --subject --match-head-commit=${main} 12`, 'unpinned'],
    ['a Tier 2 change', repo.tier2, 'gh pr merge --auto --squash --delete-branch 12', 'unpinned'],
    ['a Tier 2 change', repo.tier2, `gh pr merge --squash --auto --match-head-commit=${repo.tier2} 12`, 'admitted'],
    ['a Tier 2 change', repo.tier2, `gh pr merge --auto --squash --match-head-commit ${another} 12`, 'unpinned'],
    ['an approved held change', repo.held, 'gh pr merge --auto --squash 12', 'unpinned'],
    ['an approved held change', repo.held, `gh pr merge --auto --squash --match-head-commit ${repo.held} 12`, 'admitted'],
  ]);
  const actual = {};
  const expected = {};
  for (const [session, decide] of settingsSessions(repo)) {
    for (const [label, target, command, outcome] of rows) {
      actual[`${session}, ${label}: ${command}`] = verdict(decide(command, target, settingsHoldGh(target, approved)));
      expected[`${session}, ${label}: ${command}`] = outcome;
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: gh keeps the last of a repeated flag's values, so a merge naming `--match-head-commit` twice could pass
// the guard on its first value while GitHub merges under the second, an empty one included, which pins nothing. So in
// every session, ordinary, plain run and both Herdr marks, a `gh pr merge` carrying --match-head-commit more than once is
// refused in the spaced, `=` and empty spellings, for an approved held target and a Tier 2 one, while the same merge
// pinned once to the target's head is admitted. The expected outcomes come from review finding I of card #275 (round 1)
// and acceptance criterion 2. An outcome reads `admitted` or `refused`, and a refusal caused by a read a double does not
// answer, or a verdict that cannot be judged, reads as itself.
test('ANTI-REGRESSION: a merge naming --match-head-commit more than once is refused in every session and spelling', (t) => {
  const repo = settingsHoldRepository(t);
  const approved = settingsApproved(repo);
  // The Herdr job's saved write-up and published body name the target as their reviewed commit, as in the first settings
  // hold test above, whose fixture is local to it.
  const reviewed = (head) => edit(CLEAR, `Reviewed commit: ${HEAD_COMMIT}`, `Reviewed commit: ${head}`);
  const herdrSession = sessionDirectory({}, (remove) => t.after(remove));
  for (const head of [repo.tier2, repo.held]) {
    mkdirSync(join(herdrSession, `.claude/worklog/job_7-review-${head}`), { recursive: true });
    writeFileSync(join(herdrSession, `.claude/worklog/job_7-review-${head}/body.md`), reviewed(head));
  }
  const herdr = (options) => (command, target, exec) => {
    const reads = { git: repo.run(repo.folder), exec };
    const fixture = { cwd: herdrSession, localHead: target, pullBody: reviewed(target), pinnedPull: { ...PINNED_PULL, headRefOid: target }, pullRequest: { headRefOid: target }, settingsReads: reads };
    return pinnedDelivery(command, fixture, options, { options: { publication: reads } }).reason;
  };
  const sessions = [
    ...settingsSessions(repo),
    ...HERDR_MARKS.map(([mark, options]) => /** @type {[string, (command: string, target: string, exec: (args: string[]) => string) => string]} */ ([mark, herdr(options)])),
  ];
  const pins = (head) => /** @type {[string, string][]} */ ([
    [`--match-head-commit ${head}`, 'admitted'],
    [`--match-head-commit ${head} --match-head-commit ${head}`, 'refused'],
    [`--match-head-commit ${head} --match-head-commit=${head}`, 'refused'],
    [`--match-head-commit ${head} --match-head-commit=`, 'refused'],
    [`--match-head-commit=${head} --match-head-commit=`, 'refused'],
  ]);
  const verdict = (reason) => (reason === '' ? 'admitted' : /unexpected read|cannot be judged/.test(reason) ? reason : 'refused');
  const actual = {};
  const expected = {};
  for (const [session, decide] of sessions) {
    for (const [label, target] of [['an approved held target', repo.held], ['a Tier 2 target', repo.tier2]]) {
      for (const [pin, outcome] of pins(target)) {
        const command = `gh pr merge --squash --delete-branch ${pin} 12`;
        actual[`${session}, ${label}: ${command}`] = verdict(decide(command, target, settingsHoldGh(target, approved)));
        expected[`${session}, ${label}: ${command}`] = outcome;
      }
    }
  }
  // new behaviour: only a real --match-head-commit option counts as a pin, so in every session, ordinary, plain run and
  // both Herdr marks, a merge whose --subject value is the text `--match-head-commit` and which names one real pin to the
  // target's head is admitted, and the same merge naming two real pins is still refused. The expected outcomes come from
  // review finding 5 of card #275's pass 2 and gh's own option table, `gh help pr merge`: `-t, --subject text` takes the
  // next word as its value.
  for (const [session, decide] of sessions) {
    for (const [label, target] of [['an approved held target', repo.held], ['a Tier 2 target', repo.tier2]]) {
      for (const [pin, outcome] of [
        [`--subject --match-head-commit --match-head-commit ${target}`, 'admitted'],
        [`--subject --match-head-commit --match-head-commit ${target} --match-head-commit ${target}`, 'refused'],
      ]) {
        const command = `gh pr merge --squash --delete-branch ${pin} 12`;
        actual[`${session}, ${label}: ${command}`] = verdict(decide(command, target, settingsHoldGh(target, approved)));
        expected[`${session}, ${label}: ${command}`] = outcome;
      }
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour: Antigravity discards a hook that outruns its `timeout`, in seconds, and the call proceeds unjudged
// (https://antigravity.google/docs/hooks/?tab=cli#timeouts-and-failure-behavior), so the git guard's time limit in
// .agents/plugins/fabraik-guard/hooks.json exceeds the worst case of the reads the settings hold makes for one ready or
// merge. The longest path is a ready or pinned merge of an owner-approved held change, which reads every step: each read
// the settings hold runs through its injected git and gh runners is counted, plus the one classifier run
// judgeSettingsChange in merge-evidence.mjs starts itself. Each read is bounded by the one timeout merge-evidence.mjs
// exports as SETTINGS_READ_TIMEOUT_MS for defaultRunner's reads and that classifier run. The expected outcome comes from
// review finding 4 of card #275's pass 2 and the owner's answer: a guard time limit longer than its reads.
// The classifier run goes through no injected runner, so it is counted here.
const CLASSIFIER_RUNS = 1;
test("ANTI-REGRESSION: the Antigravity guard's time limit exceeds the worst case of the settings hold's reads for one ready or merge", (t) => {
  const readTimeout = Reflect.get(mergeEvidenceModule, 'SETTINGS_READ_TIMEOUT_MS');
  assert.ok(typeof readTimeout === 'number' && readTimeout > 0, `merge-evidence.mjs exports SETTINGS_READ_TIMEOUT_MS as a positive number: ${readTimeout}`);
  const repo = settingsHoldRepository(t);
  const approved = settingsApproved(repo);
  let reads = 0;
  const counted = (read) => (args) => {
    reads += 1;
    return read(args);
  };
  const readsOf = (command) => {
    reads = 0;
    const reason = blockReason(command, { ...inJob, cwd: repo.folder },
      /** @type {object} */ ({ publication: { git: counted(repo.run(repo.folder)), exec: counted(settingsHoldGh(repo.held, approved)) } }));
    assert.equal(reason, '', `${command} takes the longest path, judged and admitted`);
    return reads + CLASSIFIER_RUNS;
  };
  const worst = Math.max(readsOf('gh pr ready 12'), readsOf(`gh pr merge --squash --match-head-commit ${repo.held} 12`)) * readTimeout;
  const hooks = JSON.parse(readFileSync(new URL('../../.agents/plugins/fabraik-guard/hooks.json', import.meta.url), 'utf8'));
  const [{ timeout }] = hooks['fabraik-git-guard'].PreToolUse.find(({ matcher }) => matcher === 'run_command').hooks;
  assert.ok(timeout * 1000 > worst, `the guard's hook time limit ${timeout} s exceeds the settings hold's worst case ${worst / 1000} s`);
});

// new behaviour: a home's enrolled repository can have several home job worktrees, every one of the same origin and so
// the same fetched main, so a home `gh pr ready --repo` of it is judged for the settings hold in one of them rather than
// refused for having more than one: a pull request with no settings change is admitted, and one whose reply cannot be
// read is refused as unreadable, which shows the hold was judged. The expected outcomes come from review finding J of
// card #275 (round 1): the hold must not refuse the home ready it only judges. The reads answer every home job worktree
// alike, with origin acme-org/proj. An outcome reads `unreadable` where the refusal says it cannot read, and otherwise
// `admitted` or the reason itself.
test('ANTI-REGRESSION: a home ready with two home job worktrees of one origin is judged for the settings hold, not refused', () => {
  const entries = [
    { path: join(ROOT, 'worktrees', 'proj', 'job-7'), head: H1, branch: 'refs/heads/job/7', repository: 'Acme-Org/proj' },
    { path: join(ROOT, 'worktrees', 'proj', 'job-9'), head: H3, branch: 'refs/heads/job/9', repository: 'acme-org/proj' },
  ];
  const origin = 'https://github.com/acme-org/proj.git';
  const git = (args) => {
    const call = args.join(' ');
    if (call === '--no-replace-objects rev-parse --verify --quiet refs/remotes/origin/main^{commit}') return `${'a'.repeat(40)}\n`;
    if (args[0] === '--no-replace-objects' && args[1] === 'ls-tree') return `100644 ${'e'.repeat(40)} .agents/factory-settings.json\n`;
    if (args[0] === '--no-replace-objects' && args[1] === 'cat-file' && args[2] === '-e') return '';
    if (call === 'remote get-url --push --all origin' || call === 'remote get-url origin') return `${origin}\n`;
    throw new Error(`unexpected read: git ${call}`);
  };
  const exec = (readable) => (args) => {
    if (args[0] === 'repo' && args[1] === 'view') return JSON.stringify({ id: 'R_proj', nameWithOwner: 'acme-org/proj', defaultBranchRef: { name: 'main' } });
    if (args[0] === 'pr' && args[1] === 'view' && args.includes('--json')) {
      if (!readable) throw new Error('gh: pull request not found');
      const pull = { number: 12, headRefOid: HEAD_COMMIT, baseRefName: 'main', isCrossRepository: false, state: 'OPEN', url: 'https://github.com/acme-org/proj/pull/12' };
      return JSON.stringify(Object.fromEntries(args[args.indexOf('--json') + 1].split(',').filter((field) => field in pull).map((field) => [field, pull[field]])));
    }
    throw new Error(`unexpected read: gh ${args.join(' ')}`);
  };
  const decide = (readable) => blockReason('gh pr ready --repo github.com/acme-org/proj 12', inRoot,
    /** @type {object} */ ({ homeJobs: () => entries, env: {}, publication: { git, exec: exec(readable) } }));
  const verdict = (reason) => (reason === '' ? 'admitted' : /cannot read/.test(reason) ? 'unreadable' : reason);
  assert.deepEqual({ readable: verdict(decide(true)), unreadable: verdict(decide(false)) }, { readable: 'admitted', unreadable: 'unreadable' });
});

// new behaviour: the owner's settings approval is the commit status fabraik/owner-settings, so no session, ordinary,
// plain run or Herdr, writes it through `gh api` in the plain forms the deferral rule reads (any letter case of the
// context, any field flag, any method but GET), and its refusal names the verb the owner approves through, settings.mjs
// `approve-settings`; a Herdr job never runs that verb, by node in either plain spelling or as the script. A GET read, a
// status of another context, the deferral context outside a Herdr job, a mention of the verb, a settings save, and
// `approve-settings` in a session without the Herdr mark, which meets the owner's permission prompt instead, stay open.
// The expected outcomes come from card #275's acceptance criterion 3, the plan's "Who may write" and the owner's answer
// to review round 1 moving the verb into scripts/settings.mjs. A refusal reads as `refused` where it names settings, and
// otherwise as itself; a raw write's refusal is also checked for naming the verb.
test('ANTI-REGRESSION: no session writes the settings approval status raw, and a Herdr job never runs approve-settings', (t) => {
  const cwd = sessionDirectory({ 'body.md': CLEAR }, (remove) => t.after(remove));
  const statuses = `repos/acme/widgets/statuses/${HEAD_COMMIT}`;
  const description = `'description=Owner approved settings change at policy ${'a'.repeat(64)}'`;
  const rawWrites = [
    `gh api ${statuses} -f state=success -f context=fabraik/owner-settings -f ${description}`,
    `gh api ${statuses} -F state=success -F context=fabraik/owner-settings -F ${description}`,
    `gh api ${statuses} --field state=success --field context=fabraik/owner-settings --field ${description}`,
    `gh api ${statuses} --raw-field state=success --raw-field context=fabraik/owner-settings --raw-field ${description}`,
    `gh api ${statuses} -f state=success -f context=FABRAIK/OWNER-SETTINGS -f ${description}`,
    `gh api -X POST ${statuses} -f context=fabraik/owner-settings`,
  ];
  const verb = `approve-settings --pull=12 --head=${HEAD_COMMIT} --base=${'b'.repeat(64)}`;
  const runsVerb = [`node scripts/settings.mjs ${verb}`, `node ./scripts/settings.mjs ${verb}`, `scripts/settings.mjs ${verb}`];
  const open = [
    `gh api -X GET ${statuses} -f context=fabraik/owner-settings`,
    `gh api --method get ${statuses} -f context=fabraik/owner-settings`,
    `gh api ${statuses} -f state=success -f context=ci/tests -f 'description=All tests passed'`,
    'echo scripts/settings.mjs approve-settings 12',
    'grep approve-settings scripts/settings.mjs',
    'node --check scripts/settings.mjs approve-settings 12',
    'node scripts/settings.mjs main waitForOwner=always',
  ];
  const deferral = `gh api ${statuses} -f state=success -f context=fabraik/owner-deferral -f 'description=Owner approved 1 deferred finding at review ${'a'.repeat(64)}'`;
  const verdict = (reason) => (reason === '' ? 'admitted' : /\bsettings\b/.test(reason) ? 'refused' : reason);
  const sessions = /** @type {[string, (command: string) => string, boolean][]} */ ([
    ['an ordinary session', (command) => blockReason(command, inJob), false],
    ['a plain run', (command) => pinnedDelivery(command, { cwd }, { verified: false }).reason, false],
    ...HERDR_MARKS.map(([mark, options]) => /** @type {[string, (command: string) => string, boolean]} */ ([mark, (command) => pinnedDelivery(command, { cwd }, options).reason, true])),
  ]);
  const actual = {};
  const expected = {};
  for (const [session, decide, herdr] of sessions) {
    const rows = [
      ...rawWrites.map((command) => [command, 'refused']),
      ...runsVerb.map((command) => [command, herdr ? 'refused' : 'admitted']),
      ...open.map((command) => [command, 'admitted']),
      ...herdr ? [] : [[deferral, 'admitted']],
    ];
    for (const [command, outcome] of rows) {
      actual[`${session}: ${command}`] = verdict(decide(command));
      expected[`${session}: ${command}`] = outcome;
    }
    for (const command of rawWrites) {
      actual[`${session}: ${command} names the verb`] = decide(command).includes('settings.mjs approve-settings');
      expected[`${session}: ${command} names the verb`] = true;
    }
  }
  assert.deepEqual(actual, expected);
});

// new behaviour. Oracle: card #25's rule that a Codex job whose shared contracts drifted publishes nothing and can still
// withdraw. Recurring cost: twelve in-process guard decisions on stand-in reads and two session directories, no child.
test("ANTI-REGRESSION: 25 contract drift refuses a Codex job's readiness, pinned merge and direct push, and allows its return to draft", (t) => {
  const HOLD = `its shared contracts scripts/lib/process-inspection.mjs differ from its workflow version ${'c'.repeat(40)}, so it only withdraws with gh pr ready <n> --undo`;
  const session = (body) => sessionDirectory({ 'body.md': body }, (remove) => t.after(remove));
  const cwd = session(CLEAR);
  const draft = { cwd, pinnedPull: { ...PINNED_PULL, isDraft: true } };
  const squash = { cwd: session(edit(CLEAR, 'tier=code', 'tier=document')), squash: {}, localHead: SQUASH_COMMIT };
  const rows = /** @type {[string, string, object, string][]} */ ([
    ['readiness', READY, draft, 'held'],
    ['the pinned merge', PINNED_MERGE, { cwd, pinnedPull: PINNED_PULL }, 'held'],
    ['the direct push', `git push --no-follow-tags origin ${SQUASH_COMMIT}^{object}:refs/heads/main`, squash, 'held'],
    ['a return to draft', 'gh pr ready 12 --undo', { cwd, pinnedPull: PINNED_PULL }, ''],
    ['a draft creation', 'gh pr create --draft --title t --body b', { cwd }, ''],
    ['a branch push', PUSH, { cwd }, ''],
  ]);
  const outcomes = (contractHold) => Object.fromEntries(rows.map(([row, command, fixture]) => {
    const { reason } = pinnedDelivery(command, fixture, { contractHold });
    return [row, reason.includes(HOLD) ? 'held' : reason];
  }));
  assert.deepEqual(outcomes(() => ''), Object.fromEntries(rows.map(([row]) => [row, ''])), 'intact shared contracts');
  assert.deepEqual(outcomes(() => HOLD), Object.fromEntries(rows.map(([row, , , held]) => [row, held])), 'drifted shared contracts');
});

test('929 pins a Codex Herdr direct push to the checked squash', (t) => {
  const pushFor = (source, destination = 'refs/heads/main') => `git push --no-follow-tags origin ${source}^{object}:${destination}`;
  const direct = pushFor(SQUASH_COMMIT);
  const bare = `git push origin ${SQUASH_COMMIT}:refs/heads/main`;
  const legacy = 'git push origin HEAD:main';
  const document = edit(CLEAR, 'tier=code', 'tier=document');
  const cwd = sessionDirectory({ 'body.md': document }, (remove) => t.after(remove));
  const proof = { cwd, squash: {}, localHead: SQUASH_COMMIT };
  const branchLapse = /(?:pushes only its own branch|(?:push|direct).*(?:literal|refspec|form)|plain command|command on its own)/i;
  const sourceLapse = /(?:checked[- ]out squash|squash (?:commit|object|head)|source object|literal source)/i;
  const gateLapse = /^a pre-approved run session pushes main only where the pre-push hook on the remote's main judges it: /;
  const holdLapse = /wait reason holds.*\bshow-me-first\b/;
  const squashRead = (call) => call === CHECKED_SQUASH_READ;

  assert.equal(pinnedDelivery(legacy, proof, { verified: false, coordinated: true }).reason, '', 'coordinated Claude direct route');
  assert.match(pinnedDelivery(direct, proof, { verified: false, appRun: true }).reason, branchLapse, 'bounded Desktop cannot push directly');
  assert.match(pinnedDelivery(direct, proof, { verified: false, coordinated: true }).reason, branchLapse, 'coordinated Claude retains its legacy form');
  for (const appRun of [false, true]) {
    assert.equal(blockReason(legacy, inJob, { appRun }), '', 'unbounded direct push remains under the remote-main gate');
    assert.equal(blockReason(bare, inJob, { appRun }), '', 'unbounded literal refspec remains under the remote-main gate');
  }
  assert.equal(pinnedDelivery(PUSH, proof).reason, '', 'the ordinary job-branch push');

  const refusals = [];
  const refuse = (label, command, fixture, cause, reads = []) => {
    const verdict = pinnedDelivery(command, { ...proof, ...fixture });
    refusals.push({ label, verdict, cause, reads });
  };
  refuse('a different full source object', pushFor(ANSWERED_COMMIT), {}, sourceLapse, [squashRead]);
  refuse('the local checkout has moved to another full object', direct, {
    localHead: ANSWERED_COMMIT, squash: { commit: ANSWERED_COMMIT },
  }, sourceLapse, [squashRead]);
  for (const [label, command] of [
    ['legacy unpinned source and destination', legacy],
    ['former bare direct route', bare],
    ['bare source with tag following disabled', direct.replace('^{object}', '')],
    ['omission leaves tag following to Git configuration', direct.replace('--no-follow-tags ', '')],
    ['an override re-enables tag following', direct.replace(' origin ', ' --follow-tags origin ')],
    ['alternate revision suffix', direct.replace('^{object}', '^{commit}')],
    ['abbreviated source', pushFor(SQUASH_COMMIT.slice(0, 12))],
    ['symbolic source', pushFor('HEAD')],
    ['branch ref as source', pushFor('refs/heads/job/7')],
    ['noncanonical destination', pushFor(SQUASH_COMMIT, 'main')],
    ['shell redirection', `${direct} >/dev/null`],
    ['an extra shell command', `${direct} && pwd`],
  ]) refuse(label, command, {}, branchLapse);
  refuse('unarmed gate', direct, { squash: { hooksPath: null } }, gateLapse, [(call) => call === 'git config --null --get core.hooksPath']);
  refuse('changed pre-push hook bytes', direct, { squash: { edited: ['pre-push'] } }, gateLapse, [(call) => call.startsWith('git hash-object --no-filters -- ')]);
  for (const { label, fixture } of heldPinnedVersions(t, document)) refuse(label, direct, fixture, holdLapse, [squashRead]);

  const { reason, calls } = pinnedDelivery(direct, proof);
  assert.equal(reason, '', 'verified Codex Herdr may push the exact checked squash without a hold');
  for (const read of [
    'git rev-parse --show-toplevel', CHECKED_SQUASH_READ,
    'git --no-replace-objects rev-parse --verify --quiet ORIG_HEAD^{commit}',
    `git --no-replace-objects rev-parse HEAD^{tree} ${HEAD_COMMIT}^{tree}`,
    'git --no-replace-objects rev-parse HEAD:.githooks refs/remotes/origin/main:.githooks',
    `executable ${join(cwd, '.githooks', 'pre-push')}`,
  ]) assert.ok(calls.includes(read), read);
  for (const { label, verdict, cause, reads } of refusals) {
    assert.match(verdict.reason, cause, label);
    for (const read of reads) assert.ok(verdict.calls.some(read), `${label}: ${JSON.stringify(verdict.calls)}`);
  }

  const sha256Squash = '5f842a7104c9b3de6a20f58b1c4d796e0a21c5b87d9e3f4069a17c2f8d5b0e36';
  const sha256Head = 'b'.repeat(64);
  const sha256Tree = 'd'.repeat(64);
  const sha256HooksTree = 'c'.repeat(64);
  writeSavedBody(cwd, edit(document, `Reviewed commit: ${HEAD_COMMIT}\n`, `Reviewed commit: ${sha256Head}\n`), sha256Head);
  assert.equal(
    pinnedDelivery(pushFor(sha256Squash), {
      cwd,
      objectFormat: 'sha256',
      settingOid: 'a'.repeat(64),
      localHead: sha256Squash,
      squash: {
        commit: sha256Squash,
        origHead: sha256Head,
        trees: [sha256Tree, sha256Tree],
        githooks: [sha256HooksTree, sha256HooksTree],
        mainHooks: [['100755', 'blob', '5'.repeat(64), 'pre-push']],
      },
    }).reason,
    '',
    'verified Codex Herdr may push the full SHA-256 ID of the checked squash',
  );
});

const savedBodyPath = (cwd, head = HEAD_COMMIT) => join(cwd, REVIEW_FOLDER.replace(HEAD_COMMIT, head), 'body.md');
function writeSavedBody(cwd, body, head) {
  const file = savedBodyPath(cwd, head);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
}

// ── the former approval record and chat approval ────────────────────────────
// No rule names them any more, so each command meets only the rules it would meet without them. The record prefix
// and the hook's file name are built in pieces so no shell command written while editing this file holds them.

const RECORD_PREFIX = 'Appr' + 'oved:';
const HOOK_FILE = '.claude/hooks/approve-ahead' + '.mjs';

test('the guard judges a command holding the former record prefix, or naming the former chat approval files, like any other command', () => {
  const line = `${RECORD_PREFIX} card=7 edited=none`;
  const ordinary = [
    `gh issue comment 7 --body "${line}"`,
    `gh issue comment 7 --body-file - <<'EOF'\n${line} merge=screenshot\nEOF`,
    `echo '${line}' > record.md`,
    `grep -rn "${RECORD_PREFIX}" .claude/worklog`,
    `node ${HOOK_FILE} < x`,
    `node -e "import('./scripts/lib/chat-approval.mjs')"`,
    'node --test scripts/lib/chat-approval.test.mjs',
  ];
  const sessions = {
    'an unmarked session': (command) => ({ reason: blockReason(command, inJob), calls: [] }),
    'a pre-approved run session': (command) => judged(command),
    'a session whose run mark cannot be read': (command) => ({ reason: blockReason(command, inJob, { runMarkUnreadable: 'its transcript could not be read (ENOENT)' }), calls: [] }),
  };
  for (const command of ordinary) {
    for (const [session, judge] of Object.entries(sessions)) {
      const { reason, calls } = judge(command);
      assert.equal(reason, '', `${session}: ${JSON.stringify(command)}`);
      assert.deepEqual(calls, [], `${session}: ${JSON.stringify(command)}`);
    }
  }
  // A command the guard gates meets its own rule, whatever record text it carries.
  assert.equal(blockReason(`git commit --no-verify -m "${line}"`, inJob), REASON_COMMIT_NO_VERIFY);
});

test("ANTI-REGRESSION: a bound Home Codex job's claim and startup are judged on the words each script receives, before and after its worktree exists", () => {
  const REFUSED = 'claims and starts only its bound card';
  const judge = (command, project, worktree = '') => blockReason(command, undefined,
    { herdrTerminal: true, homeCodex: { refusal: '', worktree, card: 89, project } });
  const claim = 'node scripts/board-claim.mjs';
  const start = 'node scripts/resume-start.mjs';
  const own = '/home/h/worktrees/demo/job-89';
  const rows = [
    ['admit', `${claim} 89 --project demo --intake f --runtime Codex`, 'demo'],
    ['admit', `${claim} 89 --project "demo" --intake f --runtime Codex`, 'demo'],
    ['admit', `${claim} 89 --project 'demo' --intake f --runtime Codex`, 'demo'],
    ['admit', `${claim} 89 --intake f --project demo --runtime Codex`, 'demo'],
    ['admit', `${claim} 90 --project other --intake f --check`, 'demo'],
    ['admit', `${claim} --help`, 'demo'],
    ['admit', `${start} --home-job demo 89 codex`, 'demo'],
    ['admit', `${start} --home-job other 90 codex --preflight-only`, 'demo'],
    ['admit', `echo "${start} --home-job other 90 codex"`, 'demo'],
    ['refuse', `${claim} 90 --project demo --intake f --runtime Codex`, 'demo'],
    ['refuse', `${claim} 89 --project other --intake f --runtime Codex`, 'demo'],
    ['refuse', `${claim} 89 --intake f --runtime Codex`, 'demo'],
    ['refuse', `${claim} 89 --project demo --project other --intake f --runtime Codex`, 'demo'],
    ['refuse', `${claim} 90 --project other --intake f --check --runtime Codex`, 'demo'],
    ['refuse', `${start} --home-job other 89 codex`, 'demo'],
    ['refuse', `${start} --home-job demo 90 codex`, 'demo'],
    ['refuse', `${start} --home-job --preflight-only 90 codex`, 'demo'],
    ['refuse', `${start} --repo-job 89 codex 0123456789abcdef0123456789abcdef01234567`, 'demo'],
    ['refuse', `X=1 ${start} --home-job other 90 codex`, 'demo'],
    ['refuse', `true && ${start} --home-job other 90 codex`, 'demo'],
    ['admit', `${start} --home-job \\\n  demo 89 codex`, 'demo'],
    ['admit', `${start} --home-job de\\\nmo 89 codex`, 'demo'],
    ['admit', `${start} --home-job "de\\\nmo" 89 codex`, 'demo'],
    ['admit', `${start} --home-job other 90 codex --preflight-only # check`, 'demo'],
    ['admit', `${claim} --help # usage`, 'demo'],
    ['admit', `${claim} 89 --project demo --intake f --runtime Codex # mine`, 'demo'],
    ['refuse', `${start} --home-job other 90 \\\n  codex`, 'demo'],
    ['refuse', `# note\n${start} --home-job other 90 codex`, 'demo'],
    ['refuse', `${start} --home-job other 90 codex --preflight-only#`, 'demo'],
    ['refuse', `${start} --home-job 'de\\\nmo' 89 codex`, 'demo'],
    ['admit', `${start} --home-job "Example Project" 89 codex`, 'Example Project'],
    ['admit', `${start} --home-job 'Example Project' 89 codex`, 'Example Project'],
    ['admit', `${start} --home-job Example\\ Project 89 codex`, 'Example Project'],
    ['admit', `${claim} 89 --project "Example Project" --intake f --runtime Codex`, 'Example Project'],
    ['refuse', `${start} --home-job "Other Project" 89 codex`, 'Example Project'],
    ['refuse', `${start} --home-job Example Project 89 codex`, 'Example Project'],
    ['refuse', `${claim} 89 --project demo --intake f --runtime Codex`, ''],
    ['refuse', `${claim} 89 --project "" --intake f --runtime Codex`, ''],
    ['refuse', `${start} --home-job "" 89 codex`, ''],
    ['admit', `${claim} 89 --project demo --intake f --runtime Codex`, 'demo', own],
    ['refuse', `${claim} 90 --project demo --intake f --runtime Codex`, 'demo', own],
    ['refuse', `${start} --home-job demo 90 codex`, 'demo', own],
  ];
  const outcomes = rows.map(([expected, command, project, worktree]) => {
    const reason = judge(command, project, worktree);
    return { command, project, worktree, expected, actual: reason === '' ? 'admit' : reason.includes(REFUSED) ? 'refuse' : reason };
  });
  for (const row of outcomes) assert.equal(row.actual, row.expected, `${row.command} (project ${JSON.stringify(row.project)}, worktree ${JSON.stringify(row.worktree ?? '')})`);
});
