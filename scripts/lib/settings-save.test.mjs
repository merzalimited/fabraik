// settings-save.test.mjs — the settings save `node scripts/settings.mjs main <changes>`, driven as a child process
// against a scratch bare remote whose main carries Fabraik's REAL push gate, scripts/lib/docs-route.mjs and the modules
// they load, and the REAL .githooks/pre-push. The scratch checkout's scripts/ is a copy of this repository's own, so
// the command under test is the one beside this file.
//
// Fabraik-only and outside the manifest: an adopter's gate differs or is absent, so a wire test through Fabraik's
// gate cannot run in an installed suite. docs-route.test.mjs exports no scratch-remote helper, so this file keeps its
// own.
//
// Seat texts, settings texts, refusal wording and expected bytes are written out by hand from the plan, never read
// from the module under test. The manifest is written in exactly the form renderedSeats (factory-sync.mjs) writes, so
// a render that changes nothing leaves its bytes alone.
//
// Failure points are injected through hooks only, a seam the save honours: its `git worktree add` runs the checkout's
// own hooks, so a post-checkout hook marks that a worktree was made, fails the add after git registered it, or moves
// main between the fetch and the push; the remote's pre-receive hook fails the push, and its post-receive hook puts
// main back after accepting it, so the landing cannot be confirmed. The canonical origin is github.com in ssh form,
// served from the local bare remote by a fake ssh that the fixture's global git config names.
//
// Recurring cost: each test builds one or two scratch remotes holding a copy of scripts/ (about 3 MB, 130 files); not
// yet measured whole. Removal condition: remove with the save command.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtureShell } from './posix-shell.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SHELL = fixtureShell();
const NO_SHELL = 'a POSIX shell is required: install Git for Windows';

const SETTINGS_PATH = '.agents/factory-settings.json';
const MANIFEST_PATH = '.agents/factory-manifest.json';
const GATE_PATH = 'scripts/gates/pre-push-main';
const CLAUDE_SEAT = '.claude/agents/explorer.md';
const CODEX_SEAT = '.codex/agents/explorer.toml';
const CANONICAL = 'owner/canonical';

// The plan's wording, written out by hand.
const LOOSENING = 'a loosening: a pull request with the owner\'s sign-off';
const ADD_ON = 'an add-on change: a pull request with sign-off';
const NO_ROUTE = 'no settings route here: main has no push gate; use a pull request';
const NOTHING_SAVED = 'nothing was saved';
const RUN_AGAIN = 'run it again';
// Text only git, a hook or the gate prints, which the save never passes on.
const RAW_GIT = /Preparing worktree|HEAD is now at|fatal:|hint:|pre-push|remote:|^To |Everything up-to-date/m;

// A further copy of the seat fixtures in docs-route.test.mjs, which exports none. Each seat repeats a setting line in
// its instructions, where a retune must leave it alone.
const CLAUDE = [
  '---',
  'name: explorer',
  'description: Locates code and judges nothing.',
  'model: sonnet',
  'effort: low',
  'maxTurns: 20',
  'permissionMode: plan',
  'tools: Read, Glob, Grep',
  'color: blue',
  '---',
  'Locate the code; judge nothing.',
  'model: sonnet',
  '',
];
const CODEX = [
  'name = "explorer"',
  'description = "Locates code and judges nothing."',
  'model = "gpt-6-luna"',
  'model_reasoning_effort = "high"',
  'sandbox_mode = "read-only"',
  'developer_instructions = """',
  'Locate the code; judge nothing.',
  'model = "gpt-6-luna"',
  '"""',
  '',
];

const text = (lines) => lines.join('\n');

/** `lines` with the first `line` replaced by `replacement`. */
function edited(lines, line, replacement) {
  const at = lines.indexOf(line);
  assert.notEqual(at, -1, `the fixture has no line ${JSON.stringify(line)}`);
  return lines.toSpliced(at, 1, replacement);
}

// The manifest's own hash definition, over ASCII fixtures.
const sha256 = (content) => createHash('sha256').update(content).digest('hex');

/** The manifest recording each seat's text, in the form renderedSeats writes. */
const manifestText = ({ claude = text(CLAUDE), codex = text(CODEX) } = {}) => `${JSON.stringify({
  canonical: CANONICAL,
  entries: [
    { path: CLAUDE_SEAT, sha256: sha256(claude) },
    { path: CODEX_SEAT, sha256: sha256(codex) },
  ],
}, null, 2)}\n`;

// The base waits at on-screen with plan approval off, so plan approval on is a Tier 2 tightening, when-needed a Tier 3
// loosening and the Greptile add-on Tier 4.
const settingsText = (settings = {}) => `${JSON.stringify({ version: 1, seats: {}, waitForOwner: 'on-screen', planApproval: false, ...settings }, null, 2)}\n`;

function write(path, content, mode) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  if (mode !== undefined) chmodSync(path, mode);
}

/**
 * Runs `fn` over a scratch bare remote and a checkout of it. `canonical` makes the origin github.com/owner/canonical
 * in ssh form, which the manifest names, and adds the seats' src/ sources; otherwise the origin is the remote's path.
 * `gate` is the gate main carries: Fabraik's real one, or a stub that refuses every push.
 */
function withSaveRemote({ canonical = false, gate = 'real' }, fn) {
  // realpathSync(tmpdir()): on macOS os.tmpdir() is a symlink, and git prints worktree paths resolved.
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'settings-save-'));
  try {
    const remote = join(root, CANONICAL);
    const repo = join(root, 'repo');
    const markers = join(root, 'markers');
    mkdirSync(markers);
    const fakeSsh = join(root, 'fake-ssh');
    // ssh.variant simple passes the host and then the command, such as git-upload-pack 'owner/canonical'.
    write(fakeSsh, `#!/bin/sh\nfor command; do :; done\ncd '${root}' && exec sh -c "git \${command#git-}"\n`, 0o755);
    writeFileSync(join(root, 'gitconfig'), [
      '[user]', '\tname = Test', '\temail = test@test.dev',
      '[core]', `\tsshCommand = ${fakeSsh}`,
      '[ssh]', '\tvariant = simple',
      '',
    ].join('\n'));
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GIT_.*|NODE_TEST_CONTEXT)$/i.test(key)));
    Object.assign(env, {
      HOME: root,
      GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
      GIT_CONFIG_NOSYSTEM: '1',
      XDG_CONFIG_HOME: join(root, 'config'),
      XDG_STATE_HOME: join(root, 'state'),
    });
    const git = (cwd, args) => spawnSync('git', args, { cwd, encoding: 'utf8', env });
    const ok = (cwd, args) => {
      const result = git(cwd, args);
      assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
      return result.stdout.trim();
    };

    ok(root, ['init', '-q', '--bare', '-b', 'main', remote]);
    ok(root, ['init', '-q', '-b', 'main', repo]);
    cpSync(join(ROOT, 'scripts'), join(repo, 'scripts'), { recursive: true, filter: (source) => !source.endsWith('.test.mjs') });
    if (gate === 'real') chmodSync(join(repo, GATE_PATH), 0o755);
    else write(join(repo, GATE_PATH), '#!/bin/sh\necho "stub gate: refused" >&2\nexit 1\n', 0o755);
    write(join(repo, '.githooks/pre-push'), readFileSync(join(ROOT, '.githooks/pre-push')), 0o755);
    write(join(repo, SETTINGS_PATH), settingsText());
    write(join(repo, MANIFEST_PATH), manifestText());
    for (const [seat, lines] of /** @type {[string, string[]][]} */ ([[CLAUDE_SEAT, CLAUDE], [CODEX_SEAT, CODEX]])) {
      write(join(repo, seat), text(lines));
      if (canonical) write(join(repo, 'src', seat), text(lines));
    }
    ok(repo, ['add', '-A']);
    ok(repo, ['commit', '-q', '-m', 'seed']);
    ok(repo, ['remote', 'add', 'origin', remote]);
    // No hook path is set in the checkout, so only the save's own push runs the hook.
    ok(repo, ['push', '-q', 'origin', 'HEAD:main']);
    if (canonical) ok(repo, ['remote', 'set-url', 'origin', `git@github.com:${CANONICAL}`]);

    const commonDir = ok(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    const remoteMain = () => ok(remote, ['rev-parse', 'main']);
    const marker = (name) => join(markers, name);
    const hook = (place, name, body) => write(join(place === 'remote' ? remote : commonDir, 'hooks', name), `#!/bin/sh\n${body}\n`, 0o755);
    const worktrees = () => ok(repo, ['worktree', 'list', '--porcelain']).split('\n').filter((line) => line.startsWith('worktree ')).map((line) => line.slice('worktree '.length));

    fn({
      root,
      env,
      remote,
      repo,
      ok,
      remoteMain,
      marker,
      hook,
      worktrees,
      // The settings save, run as its own process from the checkout.
      save: (...edits) => spawnSync(process.execPath, [join(repo, 'scripts', 'settings.mjs'), 'main', ...edits], { cwd: repo, encoding: 'utf8', env }),
      // The file at `path` in the remote's commit `commit`.
      remoteFile: (commit, path) => ok(remote, ['show', `${commit}:${path}`]),
      // A post-checkout hook that records a worktree being made.
      tripwire: () => hook('repo', 'post-checkout', `: > '${marker('worktree')}'`),
      // Commits `change` over the remote's main and pushes it there, leaving the checkout and its origin/main as they were.
      advanceMain: (change) => {
        const head = ok(repo, ['rev-parse', 'HEAD']);
        const tracking = ok(repo, ['rev-parse', 'refs/remotes/origin/main']);
        ok(repo, ['checkout', '-q', '--detach', remoteMain()]);
        change();
        ok(repo, ['add', '-A']);
        ok(repo, ['commit', '-q', '-m', 'advance']);
        ok(repo, ['push', '-q', remote, 'HEAD:refs/heads/main']);
        const advanced = ok(repo, ['rev-parse', 'HEAD']);
        ok(repo, ['checkout', '-q', 'main']);
        ok(repo, ['reset', '-q', '--hard', head]);
        ok(repo, ['update-ref', 'refs/remotes/origin/main', tracking]);
        return advanced;
      },
      // Nothing the save made is left: no worktree beyond `kept`, no reservation, no private ref.
      assertNothingLeft: (label, kept = []) => {
        assert.deepEqual(worktrees(), [repo, ...kept], `${label}: worktrees`);
        const registered = join(commonDir, 'worktrees');
        assert.equal(existsSync(registered) ? readdirSync(registered).length : 0, kept.length, `${label}: worktree registrations`);
        const reservations = join(commonDir, 'fabraik-settings');
        assert.deepEqual(existsSync(reservations) ? readdirSync(reservations) : [], [], `${label}: reservations`);
        assert.equal(ok(repo, ['for-each-ref', 'refs/fabraik-settings/']), '', `${label}: private refs`);
      },
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const output = (result) => `${result.stdout}${result.stderr}`;

// new behaviour
test('batched Claude and Codex seats and a gate tightening land as one commit confirmed on main', () => {
  withSaveRemote({ canonical: true }, ({ remoteMain, remote, ok, remoteFile, save, assertNothingLeft }) => {
    const before = remoteMain();
    const result = save('seat.claude.explorer.model=haiku', 'seat.codex.explorer.model=gpt-6.1-terra', 'planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before, 'one commit on top of main');
    assert.equal(ok(remote, ['rev-list', '--count', `${before}..${after}`]), '1');
    assert.deepEqual(JSON.parse(remoteFile(after, SETTINGS_PATH)), JSON.parse(settingsText({ planApproval: true })));
    assert.equal(`${remoteFile(after, CLAUDE_SEAT)}\n`, text(edited(CLAUDE, 'model: sonnet', 'model: haiku')));
    assert.equal(`${remoteFile(after, CODEX_SEAT)}\n`, text(edited(CODEX, 'model = "gpt-6-luna"', 'model = "gpt-6.1-terra"')));
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.notEqual(result.stderr.trim(), '', 'step lines on stderr');
    assert.doesNotMatch(output(result), RAW_GIT);
    for (const value of ['haiku', 'gpt-6.1-terra']) assert.ok(!output(result).includes(value), `${value} printed: ${output(result)}`);
    assertNothingLeft('after the save');
  });
});

// new behaviour
test('ANTI-REGRESSION Tier 3 and Tier 4 edits are refused before any worktree or write', () => {
  withSaveRemote({}, ({ remoteMain, repo, ok, marker, save, tripwire, assertNothingLeft }) => {
    tripwire();
    const before = remoteMain();
    const cases = /** @type {[string, string[], string][]} */ ([
      ['a loosening', ['waitForOwner=when-needed'], LOOSENING],
      ['an add-on', ['greptile=true'], ADD_ON],
      ['a loosening beside a tightening', ['planApproval=true', 'waitForOwner=when-needed'], LOOSENING],
      ['an add-on beside a tightening', ['planApproval=true', 'greptile=true'], ADD_ON],
    ]);
    for (const [label, edits, route] of cases) {
      const result = save(...edits);
      assert.notEqual(result.status, 0, label);
      assert.ok(output(result).includes(route), `${label}: ${output(result)}`);
      assert.equal(remoteMain(), before, label);
      assert.equal(existsSync(marker('worktree')), false, `${label}: a worktree was made`);
      assert.equal(ok(repo, ['status', '--porcelain']), '', label);
      assertNothingLeft(label);
    }
  });
});

// new behaviour
test('a no-op batch saves nothing', () => {
  withSaveRemote({}, ({ remoteMain, marker, save, tripwire, assertNothingLeft }) => {
    tripwire();
    const before = remoteMain();
    const result = save('waitForOwner=on-screen', 'seat.claude.explorer.maxTurns=20');
    assert.equal(result.status, 0, output(result));
    assert.equal(result.stdout, 'Nothing to save\n');
    assert.equal(remoteMain(), before);
    assert.equal(existsSync(marker('worktree')), false, 'a worktree was made');
    assertNothingLeft('after a no-op batch');
  });
});

// new behaviour
test('a partial worktree add and a push failure leave no worktree, reservation or private ref', () => {
  for (const point of ['worktree add', 'push']) {
    withSaveRemote({}, ({ root, repo, ok, remoteMain, marker, hook, save, assertNothingLeft }) => {
      const other = join(root, 'other');
      ok(repo, ['worktree', 'add', '-q', '--detach', other]);
      writeFileSync(join(other, 'keep.txt'), 'kept\n');
      writeFileSync(join(repo, 'untracked.txt'), 'untracked\n');
      const status = ok(repo, ['status', '--porcelain']);
      // Each hook fails its step after git has done part of it: the add registered the worktree, the push sent its objects.
      if (point === 'worktree add') hook('repo', 'post-checkout', `: > '${marker('reached')}'\nexit 1`);
      else hook('remote', 'pre-receive', `: > '${marker('reached')}'\nexit 1`);
      const before = remoteMain();
      const result = save('planApproval=true');
      assert.notEqual(result.status, 0, `${point}: ${output(result)}`);
      assert.ok(existsSync(marker('reached')), `${point}: the failure point was never reached: ${output(result)}`);
      if (point === 'push') assert.ok(output(result).includes(NOTHING_SAVED), output(result));
      assert.equal(remoteMain(), before, point);
      assertNothingLeft(point, [other]);
      assert.equal(readFileSync(join(other, 'keep.txt'), 'utf8'), 'kept\n', point);
      assert.equal(readFileSync(join(repo, 'untracked.txt'), 'utf8'), 'untracked\n', point);
      assert.equal(ok(repo, ['status', '--porcelain']), status, point);
    });
  }
});

// new behaviour
test('a rejected push says nothing was saved; an unconfirmed push names the commit', () => {
  withSaveRemote({ gate: 'refusing' }, ({ remoteMain, save, assertNothingLeft }) => {
    const before = remoteMain();
    const result = save('planApproval=true');
    assert.notEqual(result.status, 0, output(result));
    assert.ok(output(result).includes(NOTHING_SAVED), output(result));
    assert.ok(!output(result).includes(RUN_AGAIN), `main did not move: ${output(result)}`);
    assert.ok(!result.stdout.includes('Saved to main'), result.stdout);
    assert.equal(remoteMain(), before);
    assertNothingLeft('a gate rejection');
  });

  withSaveRemote({}, ({ repo, remote, ok, remoteMain, hook, save, advanceMain, assertNothingLeft }) => {
    const before = remoteMain();
    const moved = advanceMain(() => write(join(repo, 'docs/note.md'), 'note\n'));
    // main is put back, then moved to that commit while the save builds its own.
    ok(remote, ['update-ref', 'refs/heads/main', before]);
    hook('repo', 'post-checkout', `unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY\ngit --git-dir='${remote}' update-ref refs/heads/main ${moved}`);
    const result = save('planApproval=true');
    assert.notEqual(result.status, 0, output(result));
    assert.ok(output(result).includes(NOTHING_SAVED), output(result));
    assert.ok(output(result).includes(RUN_AGAIN), output(result));
    assert.equal(remoteMain(), moved, 'main holds only the commit that moved it');
    assertNothingLeft('a push after main moved');
  });

  withSaveRemote({}, ({ remoteMain, marker, hook, save, assertNothingLeft }) => {
    const before = remoteMain();
    hook('remote', 'post-receive', `while read -r old new ref; do\n  [ "$ref" = refs/heads/main ] || continue\n  printf %s "$new" > '${marker('landed')}'\n  git update-ref refs/heads/main "$old"\ndone`);
    const result = save('planApproval=true');
    assert.equal(result.status, 1, output(result));
    const landed = readFileSync(marker('landed'), 'utf8');
    assert.match(landed, /^[0-9a-f]{40}$/);
    assert.match(output(result), new RegExp(`the save may have landed as \`?${landed}\`?; check main before running it again`));
    assert.ok(!result.stdout.includes('Saved to main'), result.stdout);
    assert.equal(remoteMain(), before);
    assertNothingLeft('an unconfirmed push');
  });
});

// new behaviour
test('ANTI-REGRESSION a checkout whose main has no gate is refused before pushing', () => {
  withSaveRemote({}, ({ repo, ok, remoteMain, marker, save, tripwire, advanceMain, assertNothingLeft }) => {
    // The checkout keeps the executable gate it was made with; only main loses it.
    const cases = /** @type {[string, () => void][]} */ ([
      ['main without the gate', () => rmSync(join(repo, GATE_PATH))],
      ['main with a gate that is not executable', () => {
        write(join(repo, GATE_PATH), readFileSync(join(ROOT, GATE_PATH)));
        ok(repo, ['add', GATE_PATH]);
        ok(repo, ['update-index', '--chmod=-x', GATE_PATH]);
      }],
    ]);
    for (const [label, change] of cases) {
      rmSync(join(repo, '.git', 'hooks', 'post-checkout'), { force: true });
      const before = advanceMain(change);
      tripwire();
      const result = save('planApproval=true');
      assert.notEqual(result.status, 0, label);
      assert.ok(output(result).includes(NO_ROUTE), `${label}: ${output(result)}`);
      assert.equal(remoteMain(), before, label);
      assert.equal(existsSync(marker('worktree')), false, `${label}: a worktree was made`);
      assertNothingLeft(label);
    }
  });
});

// new behaviour
test('fetch and push use the pinned URL and object, never origin/main, with no tags', () => {
  withSaveRemote({}, ({ repo, remote, ok, remoteMain, remoteFile, save, advanceMain, assertNothingLeft }) => {
    const stale = remoteMain();
    // main moves on without the checkout fetching it, so the checkout's origin/main is stale.
    const advanced = advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ waitForOwner: 'always' })));
    ok(repo, ['tag', '-a', 'local-tag', '-m', 'local', stale]);
    ok(repo, ['config', 'push.followTags', 'true']);
    ok(remote, ['tag', '-a', 'remote-tag', '-m', 'remote', advanced]);

    // A no-op save from the stale checkout fetches main and pushes nothing, so origin/main must stay where it was.
    const noop = save('waitForOwner=always');
    assert.equal(noop.status, 0, output(noop));
    assert.equal(noop.stdout, 'Nothing to save\n');
    assert.equal(ok(repo, ['rev-parse', 'refs/remotes/origin/main']), stale, 'a no-op save never moves origin/main');
    assert.equal(remoteMain(), advanced, 'a no-op save leaves remote main unchanged');

    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), advanced, 'the save is built on the main it fetched');
    assert.deepEqual(JSON.parse(remoteFile(after, SETTINGS_PATH)), JSON.parse(settingsText({ waitForOwner: 'always', planApproval: true })));
    // A push to origin's own URL lets git record the pushed commit as origin/main; the save itself never writes it.
    assert.ok([stale, after].includes(ok(repo, ['rev-parse', 'refs/remotes/origin/main'])), 'origin/main is its prior value or the saved commit');
    assert.equal(ok(remote, ['tag', '--list']), 'remote-tag', 'no local tag is pushed');
    assert.equal(ok(repo, ['tag', '--list']), 'local-tag', 'no remote tag is fetched');
    assertNothingLeft('after the save');
  });
});

// new behaviour
test('canonical seat retune edits src, copy and hash only', () => {
  withSaveRemote({ canonical: true }, ({ env, repo, remote, ok, remoteMain, remoteFile, save, assertNothingLeft }) => {
    const before = remoteMain();
    const result = save('seat.claude.explorer.model=opus');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.deepEqual(ok(remote, ['diff-tree', '-r', '--name-only', '--no-renames', before, after]).split('\n').sort(),
      [MANIFEST_PATH, CLAUDE_SEAT, `src/${CLAUDE_SEAT}`].sort());
    const retuned = text(edited(CLAUDE, 'model: sonnet', 'model: opus'));
    assert.equal(`${remoteFile(after, CLAUDE_SEAT)}\n`, retuned);
    assert.equal(`${remoteFile(after, `src/${CLAUDE_SEAT}`)}\n`, retuned);
    assert.equal(`${remoteFile(after, MANIFEST_PATH)}\n`, manifestText({ claude: retuned }));
    assertNothingLeft('after the save');

    // The gate on main, run over the saved commit checked out, admits it as a setting-only seat change.
    ok(repo, ['fetch', '-q', 'origin', 'main']);
    ok(repo, ['checkout', '-q', '--detach', after]);
    assert.ok(SHELL, NO_SHELL);
    const judged = spawnSync(SHELL, [GATE_PATH, before, after], { cwd: repo, encoding: 'utf8', env });
    assert.equal(judged.status, 0, judged.stderr);
    assert.equal(judged.stdout, 'setting-only\n');
  });
});
