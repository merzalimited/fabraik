// settings-save.test.mjs — the settings save `node scripts/settings.mjs main <changes>`, the pull route
// `node scripts/settings.mjs pull <changes>` and the status read `node scripts/settings.mjs status --pull=<n>`, whose
// GitHub calls a fake gh answers, driven as a child process
// against a scratch bare remote whose main carries Fabraik's REAL lane gate, its lane policy and the lane engine it runs,
// or an adopter's starter gate and lane policy as an install writes them, and the REAL .githooks/pre-push. The scratch checkout's scripts/ is a copy of this repository's own, so
// the command under test is the one beside this file. An enrolled project's remote carries a stub gate instead, and its
// clone none of these scripts but the classifier.
//
// Fabraik-only and outside the manifest: an adopter's gate differs or is absent, so a wire test through Fabraik's
// gate cannot run in an installed suite. lane-fabraik.test.mjs exports no scratch-remote helper, so this file keeps its
// own.
//
// Seat texts, settings texts, refusal wording and expected bytes are written out by hand from the plan, never read
// from the module under test. The manifest is written in exactly the form renderedSeats (factory-sync.mjs) writes, so
// a render that changes nothing leaves its bytes alone.
//
// Failure points are injected through hooks only, a seam the save honours: its `git worktree add` runs the checkout's
// own hooks, so a post-checkout hook marks that a worktree was made, fails the add after git registered it, or moves
// main between the fetch and the push; the remote's pre-receive hook fails the push, and its post-receive hook puts
// main back after accepting it, so the landing cannot be confirmed. The one exception is a stand-in git ahead of the real one on PATH,
// which changes origin between two reads of it that run no hook. The canonical origin is github.com in ssh form,
// served from the local bare remote by a fake ssh that the fixture's global git config names.
//
// Recurring cost: each test builds one or two scratch remotes holding a copy of scripts/ (about 3 MB, 130 files); not
// yet measured whole. Removal condition: remove with the save command.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { starterDirectDocsGate } from './init-project-files.mjs';
import { fixtureShell } from './posix-shell.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SHELL = fixtureShell();
const NO_SHELL = 'a POSIX shell is required: install Git for Windows';

const SETTINGS_PATH = '.agents/factory-settings.json';
const MANIFEST_PATH = '.agents/factory-manifest.json';
const GATE_PATH = 'scripts/gates/pre-push-main';
const LANE_POLICY_PATH = '.agents/lane-policy.json';
// The policy an install writes for answers that name no standard, written out by hand.
const ADOPTER_POLICY = `${JSON.stringify({
  schema: 1,
  direct: ['settings-save', 'inert-asset', 'prose'],
  settingsSave: 'render',
  assets: ['docs/'],
  reviewAssets: [
    { path: '.agents/herdr-logo.png', maxBytes: 1048576 },
    { path: '.agents/herdr-logo.svg', maxBytes: 1048576 },
  ],
  prose: ['docs/', 'README.md', 'GLOSSARY.md'],
  releaseNotes: [],
  instructionRoots: ['docs/LOCAL-CI.md'],
  citations: [],
}, null, 2)}\n`;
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

// A further copy of the seat fixtures in lane-settings.test.mjs, which exports none. Each seat repeats a setting line in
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
 * in ssh form, which the manifest names, and adds the seats' src/ sources; `github` makes the origin github.com/<github>
 * in ssh form without them, an adopter where it is not the manifest's name; otherwise the origin is the remote's path.
 * `gate` is the gate main carries: Fabraik's real one, an adopter's stock one, `none`, or a stub that refuses every push.
 * `repoName` is the checkout's folder name. An `fn` that returns a promise keeps the scratch folders until it settles.
 */
function withSaveRemote({ canonical = false, github = canonical ? CANONICAL : undefined, gate = 'real', repoName = 'repo' }, fn) {
  // realpathSync(tmpdir()): on macOS os.tmpdir() is a symlink, and git prints worktree paths resolved.
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'settings-save-'));
  let settling = false;
  try {
    const name = github ?? CANONICAL;
    const remote = join(root, name);
    const repo = join(root, repoName);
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
    // The gate on main execs the lane engine at src/scripts, so the engine and its modules sit where it finds them.
    cpSync(join(ROOT, 'src', 'scripts'), join(repo, 'src', 'scripts'), { recursive: true, filter: (source) => !source.endsWith('.test.mjs') });
    cpSync(join(ROOT, '.agents', 'card-kinds.json'), join(repo, '.agents', 'card-kinds.json'));
    // The copy holds the lane launcher and every module under scripts/lib, which the gate on main runs.
    if (gate === 'real') {
      chmodSync(join(repo, GATE_PATH), 0o755);
      write(join(repo, LANE_POLICY_PATH), readFileSync(join(ROOT, LANE_POLICY_PATH)));
    } else if (gate === 'adopter') {
      // What an install with the direct route writes: the starter gate over the lane command and the adopter policy.
      write(join(repo, GATE_PATH), starterDirectDocsGate(), 0o755);
      write(join(repo, LANE_POLICY_PATH), ADOPTER_POLICY);
      // What an installed adopter has: a lint script on main, which the pre-push hook runs where the gate admits
      // without `setting-only`, and an ignored node_modules holding eslint, which the hook looks for first.
      write(join(repo, 'package.json'), `${JSON.stringify({ name: 'adopter', private: true, scripts: { lint: 'node -e ""' } }, null, 2)}\n`);
      write(join(repo, 'node_modules/.bin/eslint'), '#!/bin/sh\nexit 0\n', 0o755);
      write(join(repo, '.git/info/exclude'), 'node_modules/\n');
    } else if (gate === 'none') rmSync(join(repo, GATE_PATH));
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
    if (github !== undefined) ok(repo, ['remote', 'set-url', 'origin', `git@github.com:${github}`]);

    const commonDir = ok(repo, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    const remoteMain = () => ok(remote, ['rev-parse', 'main']);
    const marker = (name) => join(markers, name);
    const hook = (place, name, body) => write(join(place === 'remote' ? remote : commonDir, 'hooks', name), `#!/bin/sh\n${body}\n`, 0o755);
    const worktrees = () => ok(repo, ['worktree', 'list', '--porcelain', '-z']).split('\0').filter((field) => field.startsWith('worktree ')).map((field) => field.slice('worktree '.length));

    const save = (extraEnv, edits) => spawnSync(process.execPath, [join(repo, 'scripts', 'settings.mjs'), 'main', ...edits], { cwd: repo, encoding: 'utf8', env: { ...env, ...extraEnv } });
    let ghRuns = 0;
    const viaGh = (verb, replies, args, script = PULL_GH) => {
      const calls = marker(`gh-calls-${ghRuns++}`);
      write(join(root, 'gh.cjs'), script);
      writeFileSync(join(root, 'gh-replies.json'), JSON.stringify({ name, ...replies, calls }));
      const result = spawnSync(process.execPath, [join(repo, 'scripts', 'settings.mjs'), verb, ...args],
        { cwd: repo, encoding: 'utf8', env: { ...env, BOARD_TOOLKIT_GH: JSON.stringify([process.execPath, join(root, 'gh.cjs')]) } });
      return { result, calls: existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [] };
    };

    const outcome = fn({
      root,
      env,
      commonDir,
      remote,
      repo,
      ok,
      remoteMain,
      marker,
      hook,
      worktrees,
      // `settings.mjs <verb> <args>` as its own process from the checkout, with the fake gh `script` answering from
      // `replies`, whose `name`, where given, is the repository origin names, and the calls it recorded.
      viaGh,
      // The settings save, run as its own process from the checkout.
      save: (...edits) => save({}, edits),
      // The pull and undo routes as their own processes from the checkout, with the fake gh answering `gh` as PULL_GH says,
      // and the calls it recorded. The shim lives in the scratch folder, so it goes with it; fake-gh.mjs's environment
      // starts from the runner's, not the fixture's.
      pull: (/** @type {{ number?: number | null, head?: string }} */ { number = 7, head } = {}, /** @type {string[]} */ ...edits) => viaGh('pull', { number, head }, edits),
      undo: (/** @type {{ number?: number | null, head?: string }} */ { number = 7, head } = {}, /** @type {string} */ commit) => viaGh('undo', { number, head }, [commit]),
      // `status --pull=<number>` as its own process from the checkout, with the fake gh answering as STATUS_GH says from
      // `replies`, and the calls it recorded.
      status: (/** @type {{ pulls: Record<string, object>, statuses?: Record<string, object[] | null> }} */ replies, /** @type {number} */ number) => viaGh('status', replies, [`--pull=${number}`], STATUS_GH),
      // The save with git's own trace, which names every git command it runs, written to a file returned beside it.
      traced: (...edits) => {
        const trace = marker('trace');
        const result = save({ GIT_TRACE: trace }, edits);
        return { result, trace: existsSync(trace) ? readFileSync(trace, 'utf8') : '' };
      },
      // The file at `path` in the remote's commit `commit`.
      remoteFile: (commit, path) => ok(remote, ['show', `${commit}:${path}`]),
      // A post-checkout hook that records a worktree being made.
      tripwire: () => hook('repo', 'post-checkout', `: > '${marker('worktree')}'`),
      // Commits `change` over the remote's main and pushes it there, leaving the checkout and its origin/main as they were.
      advanceMain: (change, message = 'advance') => {
        const head = ok(repo, ['rev-parse', 'HEAD']);
        const tracking = ok(repo, ['rev-parse', 'refs/remotes/origin/main']);
        ok(repo, ['checkout', '-q', '--detach', remoteMain()]);
        change();
        ok(repo, ['add', '-A']);
        ok(repo, ['commit', '-q', '-m', message]);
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
    if (outcome instanceof Promise) {
      settling = true;
      return outcome.finally(() => rmSync(root, { recursive: true, force: true }));
    }
  } finally {
    if (!settling) rmSync(root, { recursive: true, force: true });
  }
}

const output = (result) => `${result.stdout}${result.stderr}`;

// The fake `gh` the pull route reaches through BOARD_TOOLKIT_GH, its replies in gh-replies.json beside it: `name` is
// origin's repository. It answers the repository read, `pr create` with pull request `number`, failing where that is
// null, and `pr view` of that number with an open draft based on main at `head`, or, where `head` is undefined, at the
// commit the remote holds for the branch `pr create` named. It fails any other call, a commit status read included, and
// records every call, with the text of its body file, in the `calls` file.
const PULL_GH = String.raw`
const { appendFileSync, readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const args = process.argv.slice(2);
const { name, number, head, calls } = JSON.parse(readFileSync(join(__dirname, 'gh-replies.json'), 'utf8'));
const option = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const bodyFile = option('--body-file');
appendFileSync(calls, JSON.stringify({ args, body: bodyFile === undefined ? undefined : readFileSync(bodyFile, 'utf8') }) + '\n');
let reply;
if (args[0] === 'repo' && args[1] === 'view') reply = JSON.stringify({ id: 'R_pull', nameWithOwner: name, defaultBranchRef: { name: 'main' } });
else if (args[0] === 'pr' && args[1] === 'create' && number !== null) reply = 'https://github.com/' + name + '/pull/' + number + '\n';
else if (args[0] === 'pr' && args[1] === 'view' && args[2] === String(number)) {
  const created = readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)).find((call) => call.args[0] === 'pr' && call.args[1] === 'create');
  const branch = created.args[created.args.indexOf('--head') + 1];
  const pushed = execFileSync('git', ['--git-dir', join(__dirname, name), 'rev-parse', '--verify', 'refs/heads/' + branch], { encoding: 'utf8' }).trim();
  reply = JSON.stringify({ number, state: 'OPEN', isDraft: true, baseRefName: 'main', headRefOid: head ?? pushed });
}
if (reply === undefined) {
  process.stderr.write('fake gh: unexpected call ' + args.join(' '));
  process.exitCode = 1;
} else process.stdout.write(reply);
`;

// The fake `gh` the status route reaches through BOARD_TOOLKIT_GH, its replies in gh-replies.json beside it: `name` is
// origin's repository. It answers the repository read; `pr view <n>` where `pulls[n]` holds `{ state, head, base, cross,
// mergeCommit, url }`, as gh's fields number, state, baseRefName (main unless given), headRefOid, isCrossRepository,
// mergedAt (set only for MERGED), mergeCommit `{ oid }` and url, absent unless given; `pr list` with `listed`, where that
// is given; and the commit status read of `name`'s commit <sha>, with `statuses[sha]`, none where absent, and failing
// where that is null. An api call's `--hostname <host>` is recorded but
// does not change the reply. It fails any other call, and records every call in the `calls` file.
const STATUS_GH = String.raw`
const { appendFileSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const args = process.argv.slice(2);
const { name, pulls = {}, listed, statuses = {}, calls } = JSON.parse(readFileSync(join(__dirname, 'gh-replies.json'), 'utf8'));
appendFileSync(calls, JSON.stringify({ args }) + '\n');
const bare = args.filter((arg, at) => arg !== '--hostname' && args[at - 1] !== '--hostname');
const pull = args[0] === 'pr' && args[1] === 'view' ? pulls[args[2]] : undefined;
const read = bare[0] === 'api' && bare.length === 2 ? /^repos\/([^/]+\/[^/]+)\/commits\/([0-9a-f]{40})\/status\?per_page=100$/.exec(bare[1]) : null;
let reply;
if (args[0] === 'repo' && args[1] === 'view') reply = JSON.stringify({ id: 'R_status', nameWithOwner: name, defaultBranchRef: { name: 'main' } });
else if (pull) {
  reply = JSON.stringify({ number: Number(args[2]), state: pull.state, baseRefName: pull.base ?? 'main', headRefOid: pull.head, isCrossRepository: pull.cross ?? false,
    mergedAt: pull.state === 'MERGED' ? '2026-01-01T00:00:00Z' : null, mergeCommit: pull.mergeCommit ? { oid: pull.mergeCommit } : null, url: pull.url });
} else if (args[0] === 'pr' && args[1] === 'list' && listed !== undefined) reply = JSON.stringify(listed);
else if (read && read[1] === name && statuses[read[2]] !== null) {
  const list = statuses[read[2]] ?? [];
  reply = JSON.stringify({ sha: read[2], total_count: list.length, statuses: list });
}
if (reply === undefined) {
  process.stderr.write('fake gh: unexpected call ' + args.join(' '));
  process.exitCode = 1;
} else process.stdout.write(reply);
`;

// new behaviour
test('settings state prints fetched main\'s seats and the cap after fetching origin, and fails loudly when origin cannot be fetched', () => {
  withSaveRemote({}, ({ repo, remote, root, env, ok, remoteMain, advanceMain }) => {
    const state = () => spawnSync(process.execPath, [join(repo, 'scripts', 'settings.mjs'), 'state'], { cwd: repo, encoding: 'utf8', env });
    // Main moves on after the checkout was made, so only a fetch of origin lets the read see the new commit.
    const advanced = advanceMain(() => write(join(repo, 'docs/note.md'), 'note\n'));
    assert.equal(advanced, remoteMain());
    const read = state();
    assert.equal(read.status, 0, output(read));
    assert.equal(read.stdout.trimEnd().split('\n').length, 1, 'one JSON line');
    const document = JSON.parse(read.stdout);
    assert.deepEqual(Object.keys(document).sort(), ['cap', 'project', 'readAt', 'schema']);
    assert.equal(document.project.oid, ok(remote, ['rev-parse', 'main']));
    // The seats' values as the fixture writes them, and the default cap.
    assert.equal(document.cap, 5);
    const seats = Object.fromEntries(document.project.seats.map(({ runtime, seat, shipped }) => [`${runtime}.${seat}`, shipped]));
    assert.equal(seats['claude.explorer'].model, 'sonnet');
    assert.equal(seats['claude.explorer'].effort, 'low');
    assert.equal(seats['claude.explorer'].maxTurns, 20);
    assert.equal(seats['codex.explorer'].model, 'gpt-6-luna');

    // Origin that cannot be fetched fails loudly: exit 1, the cause on stderr and no project on stdout.
    renameSync(remote, join(root, 'moved-aside'));
    const failed = state();
    assert.equal(failed.status, 1, output(failed));
    assert.ok(!failed.stdout.includes('"project"'), failed.stdout);
    assert.match(failed.stderr, /^settings: /m);
  });
});

// The machine's lead file under the fixture's XDG_CONFIG_HOME, written as `text`.
const writeLead = (env, text) => write(join(env.XDG_CONFIG_HOME, 'fabraik', 'lead.json'), text);

// Card #104 claim T: a fetch of origin that outruns its bound is a failed fetch, so the reader gives up on the project and
// still prints the cap. The fixture's origin stalls before serving; the bound is shortened in process through `main`.
// Limits repair R2: the call runs under the fixture environment, so the fetch inherits no runner `GIT_*` variable that
// could make git refuse at once.
// new behaviour
test('settings state gives up a fetch that outruns its bound and still prints the cap', () => withSaveRemote({}, async ({ repo, env, ok, advanceMain }) => {
  const { main } = await import(pathToFileURL(join(repo, 'scripts', 'settings.mjs')).href);
  writeLead(env, '{"cap":3}\n');
  // The fetch has something to bring only because main moved on, and the origin sleeps before it serves it.
  advanceMain(() => write(join(repo, 'docs/note.md'), 'note\n'));
  ok(repo, ['config', 'remote.origin.uploadpack', 'sleep 3; git-upload-pack']);
  const printed = [];
  const failed = [];

  const runnerEnv = process.env;
  process.env = env;
  let code;
  try {
    code = await main(['state'], { root: repo, env, print: (line) => printed.push(line), printError: (line) => failed.push(line), fetchTimeoutMs: 300 });
  } finally {
    process.env = runnerEnv;
  }
  assert.equal(code, 1, failed.join('\n'));
  assert.deepEqual(printed.map((line) => JSON.parse(line)), [{ cap: 3 }], 'the cap alone, no project');
  assert.deepEqual(failed, ['settings: main could not be fetched from origin']);
}));

// Card #104 review repair, claim H: the cap is read before the fetch and apart from the project.
// new behaviour
test('settings state reads the cap apart from the project: a cap problem keeps the seats and a failed fetch still prints the cap', () => {
  withSaveRemote({}, ({ repo, remote, root, env }) => {
    const state = () => spawnSync(process.execPath, [join(repo, 'scripts', 'settings.mjs'), 'state'], { cwd: repo, encoding: 'utf8', env });

    // A cap the lead file cannot give is the document's cap problem, the seats still printed.
    writeLead(env, '{"cap":0}\n');
    const broken = state();
    assert.equal(broken.status, 0, output(broken));
    const document = JSON.parse(broken.stdout);
    assert.equal(typeof document.cap?.problem, 'string', `the cap is a problem: ${JSON.stringify(document.cap)}`);
    assert.deepEqual(document.project.seats.map(({ runtime, seat }) => `${runtime}.${seat}`).sort(), ['claude.explorer', 'codex.explorer']);

    // A failed fetch still prints the cap the lead file holds, alone, and exits 1 with the cause on stderr.
    writeLead(env, '{"cap":3}\n');
    renameSync(remote, join(root, 'moved-aside'));
    const offline = state();
    assert.equal(offline.status, 1, output(offline));
    assert.deepEqual(JSON.parse(offline.stdout), { cap: 3 });
    assert.match(offline.stderr, /^settings: /m);
  });
});

// Card #104 review repair, claim K: the readers' refusals can quote the settings file, so state prints a fixed sentence
// naming the file in their place. The marker stands for a private value pasted into a field of the wrong shape.
// new behaviour
test('settings state never prints the settings file\'s content in a refusal', () => {
  withSaveRemote({}, ({ repo, env, advanceMain }) => {
    const MARKER = 'SYNTHETIC_PRIVATE_MARKER';
    const state = () => spawnSync(process.execPath, [join(repo, 'scripts', 'settings.mjs'), 'state'], { cwd: repo, encoding: 'utf8', env });

    writeLead(env, `{"cap":"${MARKER}"}\n`);
    const capRead = state();
    assert.ok(!output(capRead).includes(MARKER), `the cap file's content is printed: ${output(capRead)}`);
    assert.equal(capRead.status, 0, output(capRead));
    assert.ok(JSON.parse(capRead.stdout).cap.problem.includes('lead.json'), `the cap problem names its file: ${capRead.stdout}`);

    // A lead file that is not JSON, its text carrying the marker.
    writeLead(env, `{cap: ${MARKER}`);
    const capText = state();
    assert.ok(!output(capText).includes(MARKER), `the non-JSON cap file's content is printed: ${output(capText)}`);

    // A project that cannot be read prints the cap alone first: that line must not carry the lead file's content either.
    writeLead(env, `{"cap":"${MARKER}"}\n`);
    advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ planApproval: [MARKER] })));
    const projectRead = state();
    assert.ok(!output(projectRead).includes(MARKER), `the settings file's content is printed: ${output(projectRead)}`);
    assert.notEqual(projectRead.status, 0, 'a project that cannot be read fails');
    assert.ok(projectRead.stderr.includes(SETTINGS_PATH), `the refusal names the settings file: ${projectRead.stderr}`);
    assert.equal(typeof JSON.parse(projectRead.stdout).cap.problem, 'string', `the pre-failure cap is a problem: ${projectRead.stdout}`);

    // A settings file on main that is not JSON, its text carrying the marker.
    writeLead(env, '{"cap":3}\n');
    advanceMain(() => write(join(repo, SETTINGS_PATH), `{planApproval: ${MARKER}`));
    const projectText = state();
    assert.ok(!output(projectText).includes(MARKER), `the non-JSON settings file's content is printed: ${output(projectText)}`);
    assert.notEqual(projectText.status, 0, 'a settings file that is not JSON fails');
  });
});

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
test('settings main refuses an untiered key naming the pull route', () => {
  withSaveRemote({}, ({ remoteMain, repo, ok, marker, save, tripwire, assertNothingLeft }) => {
    tripwire();
    const before = remoteMain();
    const cases = /** @type {[string, string[], string][]} */ ([
      ['an untiered key', ['jobHistory=true', 'planApproval=true'], 'node scripts/settings.mjs pull'],
      ['securityProfiles', ['securityProfiles={"R_alpha":"personal-tool"}'], 'securityProfiles has no tier: change it with node scripts/settings.mjs pull'],
    ]);
    for (const [label, edits, route] of cases) {
      const result = save(...edits);
      assert.notEqual(result.status, 0, `${label}: ${output(result)}`);
      assert.ok(output(result).includes(route), `${label}: ${output(result)}`);
      assert.equal(remoteMain(), before, label);
      assert.equal(existsSync(marker('worktree')), false, `${label}: a worktree was made`);
      assert.equal(ok(repo, ['status', '--porcelain']), '', label);
      assertNothingLeft(`after ${label}`);
    }
  });
});

// new behaviour
test('ANTI-REGRESSION: settings main saves only defaultJobRuntime straight to main when it is set, changed and cleared', () => {
  withSaveRemote({ canonical: true }, ({ repo, remoteMain, remote, ok, remoteFile, save, advanceMain, assertNothingLeft }) => {
    for (const [edit, saved] of /** @type {[string, object][]} */ ([
      ['defaultJobRuntime=codex', { defaultJobRuntime: 'codex' }],
      ['defaultJobRuntime=claude', { defaultJobRuntime: 'claude' }],
      ['defaultJobRuntime=default', {}],
    ])) {
      const before = remoteMain();
      const result = save(edit);
      assert.equal(result.status, 0, `${edit}: ${output(result)}`);
      const after = remoteMain();
      assert.equal(ok(remote, ['rev-parse', `${after}^`]), before, `${edit}: one commit on top of main`);
      assert.equal(ok(remote, ['rev-list', '--count', `${before}..${after}`]), '1', edit);
      assert.deepEqual(changedPaths(ok, remote, before, after), [SETTINGS_PATH], edit);
      assert.deepEqual(JSON.parse(remoteFile(after, SETTINGS_PATH)), JSON.parse(settingsText(saved)), edit);
      assertNothingLeft(`after ${edit}`);
    }

    // A proposal equal to main's effective value is never written.
    const before = advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ planApproval: undefined })));
    const result = save('defaultJobRuntime=codex', 'planApproval=false');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.deepEqual(changedPaths(ok, remote, before, after), [SETTINGS_PATH], 'a batch with an unchanged proposal');
    assert.deepEqual(JSON.parse(remoteFile(after, SETTINGS_PATH)), JSON.parse(settingsText({ planApproval: undefined, defaultJobRuntime: 'codex' })), 'a batch with an unchanged proposal');
    assertNothingLeft('after a batch with an unchanged proposal');
  });

  // An adopter's save of this key renders nothing, even where a render would rewrite main's manifest.
  withSaveRemote({ gate: 'adopter' }, ({ repo, remoteMain, remote, ok, save, advanceMain, assertNothingLeft }) => {
    const before = advanceMain(() => write(join(repo, MANIFEST_PATH), JSON.stringify(JSON.parse(manifestText()))));
    const result = save('defaultJobRuntime=codex');
    assert.equal(result.status, 0, output(result));
    assert.deepEqual(changedPaths(ok, remote, before, remoteMain()), [SETTINGS_PATH], 'an adopter with a compact manifest');
    assertNothingLeft('after an adopter save over a compact manifest');
  });
});

// new behaviour
test('ANTI-REGRESSION: settings main refuses defaultJobRuntime beside any other change and writes nothing', () => {
  withSaveRemote({ canonical: true }, ({ remoteMain, repo, ok, marker, save, tripwire, assertNothingLeft }) => {
    tripwire();
    const before = remoteMain();
    for (const [companion, route] of [
      ['jobHistory=true', 'jobHistory has no tier: change it with node scripts/settings.mjs pull'],
      ['waitForOwner=when-needed', LOOSENING],
      ['greptile=true', ADD_ON],
      ['planApproval=true', 'defaultJobRuntime is saved alone'],
      ['seat.claude.explorer.model=haiku', 'defaultJobRuntime is saved alone'],
    ]) {
      const result = save('defaultJobRuntime=codex', companion);
      assert.notEqual(result.status, 0, companion);
      assert.ok(output(result).includes(route), `${companion}: ${output(result)}`);
      assert.equal(remoteMain(), before, companion);
      assert.equal(existsSync(marker('worktree')), false, `${companion}: a worktree was made`);
      assert.equal(ok(repo, ['status', '--porcelain']), '', companion);
      assertNothingLeft(`after ${companion}`);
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

// The paths the commit `after` changes against its parent `before`, sorted.
const changedPaths = (ok, remote, before, after) => ok(remote, ['diff-tree', '-r', '--name-only', '--no-renames', before, after]).split('\n').sort();
// The line GIT_TRACE writes when the save runs a fetch.
const FETCHED = /built-in: git fetch /;
// A JavaScript stack trace, which an uncaught error prints.
const STACK = /\n\s+at .+:\d+:\d+/;

// The pinned override, which equals the shipped model.
const PINNED = settingsText({ seats: { claude: { explorer: { model: 'sonnet' } } } });

/** Renders the settings over `commit` checked out in `repo` with the adopter's own command, which must change nothing. */
function assertRendered(ok, repo, env, commit) {
  ok(repo, ['checkout', '-q', '--detach', commit]);
  const render = spawnSync(process.execPath, ['scripts/factory-sync.mjs', '--render'], { cwd: repo, encoding: 'utf8', env });
  assert.equal(render.status, 0, render.stderr);
  assert.equal(ok(repo, ['status', '--porcelain']), '', 'the commit is not the full render of its settings');
  ok(repo, ['checkout', '-q', 'main']);
}

// new behaviour
test('an adopter clear of a stored override equal to the shipped value saves its removal', () => {
  withSaveRemote({ gate: 'adopter' }, ({ env, repo, remote, ok, remoteMain, remoteFile, save, advanceMain, assertNothingLeft }) => {
    const before = advanceMain(() => {
      write(join(repo, SETTINGS_PATH), PINNED);
      const render = spawnSync(process.execPath, ['scripts/factory-sync.mjs', '--render'], { cwd: repo, encoding: 'utf8', env });
      assert.equal(render.status, 0, render.stderr);
    });
    const result = save('seat.claude.explorer.model=default');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.deepEqual(JSON.parse(remoteFile(after, SETTINGS_PATH)), JSON.parse(settingsText()));
    assert.equal(`${remoteFile(after, MANIFEST_PATH)}\n`, manifestText(), 'the manifest is not back to the shipped record');
    assert.equal(`${remoteFile(after, CLAUDE_SEAT)}\n`, text(CLAUDE));
    assertNothingLeft('after the clear');
    assertRendered(ok, repo, env, after);
  });
});

// new behaviour
test('an adopter shipped-equal value for a seat setting with no stored override saves nothing beside another override', () => {
  withSaveRemote({ gate: 'adopter' }, ({ env, repo, remoteMain, marker, save, tripwire, advanceMain, assertNothingLeft }) => {
    // The seat stores an override on model only, so maxTurns has none.
    const before = advanceMain(() => {
      write(join(repo, SETTINGS_PATH), PINNED);
      const render = spawnSync(process.execPath, ['scripts/factory-sync.mjs', '--render'], { cwd: repo, encoding: 'utf8', env });
      assert.equal(render.status, 0, render.stderr);
    });
    tripwire();
    const result = save('seat.claude.explorer.maxTurns=20');
    assert.equal(result.status, 0, output(result));
    assert.equal(result.stdout, 'Nothing to save\n');
    assert.equal(remoteMain(), before);
    assert.equal(existsSync(marker('worktree')), false, 'a worktree was made');
    assertNothingLeft('a shipped-equal value beside another override');
  });
});

// new behaviour
test('a corrupt machine-local lead file neither stops a save nor is blamed on main', () => {
  withSaveRemote({}, ({ root, remote, ok, remoteMain, remoteFile, save, assertNothingLeft }) => {
    write(join(root, 'config', 'fabraik', 'lead.json'), '{ not json\n');
    const before = remoteMain();
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.deepEqual(JSON.parse(remoteFile(after, SETTINGS_PATH)), JSON.parse(settingsText({ planApproval: true })));
    assert.ok(!output(result).includes('settings on main'), output(result));
    assertNothingLeft('after the save');
  });
});

// new behaviour
test('a stale adopter gate refusal names replacing its helper through a pull request as the remedy', () => {
  withSaveRemote({ gate: 'refusing' }, ({ remoteMain, save, assertNothingLeft }) => {
    const before = remoteMain();
    const result = save('planApproval=true');
    assert.equal(result.status, 1, output(result));
    assert.ok(output(result).includes(NOTHING_SAVED), output(result));
    assert.ok(output(result).includes('replace the gate with this release\'s starter gate through a pull request'), output(result));
    assert.ok(!output(result).includes('which replaces'), output(result));
    assert.equal(remoteMain(), before);
    assertNothingLeft('a stale gate refusal');
  });
});

// new behaviour
// Git quotes no path in its plain listing, and a newline, the one character that splits it, is invalid in a Windows path.
test('a worktree path the plain listing splits is still verified as registered', { skip: process.platform === 'win32' && 'no Windows path can hold a newline' }, () => {
  withSaveRemote({ repoName: 'repo\nsplit' }, ({ repo, remote, ok, remoteMain, remoteFile, save, assertNothingLeft }) => {
    assert.ok(!ok(repo, ['worktree', 'list', '--porcelain']).split('\n').includes(`worktree ${repo}`), 'the plain listing keeps the path whole');
    const before = remoteMain();
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.deepEqual(JSON.parse(remoteFile(after, SETTINGS_PATH)), JSON.parse(settingsText({ planApproval: true })));
    assertNothingLeft('after the save');
  });
});

// new behaviour
test('a failed worktree listing is reported as unverified, never treated as unregistered', () => {
  withSaveRemote({}, ({ repo, commonDir, ok, remoteMain, marker, hook, save, worktrees }) => {
    const config = join(commonDir, 'config');
    const kept = readFileSync(config);
    // The add registers the worktree, then every later git command, the listing included, fails on the broken config.
    hook('repo', 'post-checkout', `pwd -P > '${marker('tree')}'\nprintf '[broken\\n' >> '${config}'`);
    const before = remoteMain();
    const result = save('planApproval=true');
    writeFileSync(config, kept);
    assert.equal(result.status, 1, output(result));
    assert.ok(output(result).includes(NOTHING_SAVED), output(result));
    assert.doesNotMatch(output(result), STACK);
    const tree = readFileSync(marker('tree'), 'utf8').trim();
    assert.ok(output(result).includes(tree), `the unverified worktree is not reported: ${output(result)}`);
    assert.ok(output(result).includes('refs/fabraik-settings/'), `the private ref is not reported: ${output(result)}`);
    assert.ok(worktrees().includes(tree), 'the worktree is still registered');
    assert.ok(existsSync(tree), 'a registered worktree\'s folder was deleted as if it were unregistered');
    assert.equal(remoteMain(), before);
    ok(repo, ['worktree', 'remove', '--force', tree]);
  });
});

// new behaviour
test('a removal error still removes the private ref and reports every leftover', () => {
  withSaveRemote({}, ({ repo, ok, marker, hook, save, worktrees }) => {
    // The worktree gets a folder its removal cannot empty.
    hook('repo', 'post-checkout', `pwd -P > '${marker('tree')}'\nmkdir locked && : > locked/file && chmod 555 locked`);
    const result = save('planApproval=true');
    const tree = readFileSync(marker('tree'), 'utf8').trim();
    if (existsSync(join(tree, 'locked'))) chmodSync(join(tree, 'locked'), 0o755);
    assert.equal(result.status, 1, output(result));
    assert.doesNotMatch(output(result), STACK);
    assert.ok(output(result).includes(tree), `the leftover folder is not reported: ${output(result)}`);
    assert.equal(ok(repo, ['for-each-ref', 'refs/fabraik-settings/']), '', 'the private ref was left behind');
    if (worktrees().includes(tree)) ok(repo, ['worktree', 'remove', '--force', tree]);
    rmSync(tree, { recursive: true, force: true });
  });
});

// new behaviour
test('an adopter seat save commits the settings file and the full seat render only', () => {
  withSaveRemote({ gate: 'adopter' }, ({ env, repo, remote, ok, remoteMain, remoteFile, save, assertNothingLeft }) => {
    const before = remoteMain();
    const result = save('seat.claude.explorer.model=haiku', 'seat.codex.explorer.model=gpt-6.1-terra');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.deepEqual(JSON.parse(remoteFile(after, SETTINGS_PATH)), JSON.parse(settingsText({ seats: { claude: { explorer: { model: 'haiku' } }, codex: { explorer: { model: 'gpt-6.1-terra' } } } })));
    assert.equal(`${remoteFile(after, CLAUDE_SEAT)}\n`, text(edited(CLAUDE, 'model: sonnet', 'model: haiku')));
    assert.equal(`${remoteFile(after, CODEX_SEAT)}\n`, text(edited(CODEX, 'model = "gpt-6-luna"', 'model = "gpt-6.1-terra"')));
    // The render records each overridden seat's defaults in the manifest beside the seat files.
    assert.deepEqual(changedPaths(ok, remote, before, after), [SETTINGS_PATH, MANIFEST_PATH, CLAUDE_SEAT, CODEX_SEAT].sort());
    assertNothingLeft('after the save');
    assertRendered(ok, repo, env, after);
  });
});

// new behaviour
test('git replacement objects change neither what the save reads nor what it pushes', () => {
  withSaveRemote({}, ({ repo, remote, ok, remoteMain, remoteFile, save, marker, assertNothingLeft }) => {
    const before = remoteMain();
    // main's settings blob is replaced locally by one that already holds the change.
    const replacement = marker('replacement');
    writeFileSync(replacement, settingsText({ planApproval: true, waitForOwner: 'always' }));
    const blob = ok(repo, ['hash-object', '-w', replacement]);
    ok(repo, ['replace', ok(repo, ['rev-parse', `${before}:${SETTINGS_PATH}`]), blob]);
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.equal(`${remoteFile(after, SETTINGS_PATH)}\n`, settingsText({ planApproval: true }));
    assert.deepEqual(changedPaths(ok, remote, before, after), [SETTINGS_PATH]);
    assertNothingLeft('after the save');
  });
});

// new behaviour
test('ANTI-REGRESSION an origin with a separate push destination is refused before any fetch', () => {
  for (const setting of ['pushInsteadOf', 'pushurl']) {
    withSaveRemote({}, ({ root, repo, remote, ok, remoteMain, marker, traced, tripwire, assertNothingLeft }) => {
      const other = join(root, 'other.git');
      ok(root, ['init', '-q', '--bare', '-b', 'main', other]);
      if (setting === 'pushInsteadOf') ok(repo, ['config', `url.${other}.pushInsteadOf`, remote]);
      else ok(repo, ['config', 'remote.origin.pushurl', other]);
      tripwire();
      const before = remoteMain();
      const { result, trace } = traced('planApproval=true');
      assert.equal(result.status, 1, `${setting}: ${output(result)}`);
      assert.ok(output(result).includes(NOTHING_SAVED), `${setting}: ${output(result)}`);
      assert.ok(!output(result).includes(other), `${setting}: the push URL was printed: ${output(result)}`);
      assert.match(trace, /built-in: git /, `${setting}: git's trace recorded nothing`);
      assert.doesNotMatch(trace, FETCHED, `${setting}: main was fetched`);
      assert.equal(existsSync(marker('worktree')), false, `${setting}: a worktree was made`);
      assert.equal(remoteMain(), before, setting);
      assert.equal(ok(other, ['for-each-ref']), '', `${setting}: the push reached another repository`);
      assertNothingLeft(setting);
    });
  }
});

// new behaviour
test('a push URL rewrite that applies to the fetched URL itself is refused before any fetch', () => {
  withSaveRemote({}, ({ root, repo, remote, ok, remoteMain, marker, traced, tripwire, assertNothingLeft }) => {
    const alias = 'https://alias.invalid/owner/canonical';
    const other = join(root, 'other.git');
    ok(root, ['init', '-q', '--bare', '-b', 'main', other]);
    // origin names an alias git rewrites to the remote, and a push to the remote is rewritten to the other repository.
    ok(repo, ['remote', 'set-url', 'origin', alias]);
    ok(repo, ['config', `url.${remote}.insteadOf`, alias]);
    ok(repo, ['config', `url.${other}.pushInsteadOf`, remote]);
    tripwire();
    const before = remoteMain();
    const { result, trace } = traced('planApproval=true');
    assert.equal(result.status, 1, output(result));
    assert.ok(output(result).includes(NOTHING_SAVED), output(result));
    assert.ok(!output(result).includes(other), `the push URL was printed: ${output(result)}`);
    assert.match(trace, /built-in: git /, 'git\'s trace recorded nothing');
    assert.doesNotMatch(trace, FETCHED, 'main was fetched');
    assert.equal(existsSync(marker('worktree')), false, 'a worktree was made');
    assert.equal(remoteMain(), before);
    assert.equal(ok(other, ['for-each-ref']), '', 'the push reached another repository');
    assertNothingLeft('a rewritten push');
  });
});

// new behaviour
test('a fetch URL rewrite of origin\'s resolved URL is refused before any fetch', () => {
  withSaveRemote({}, ({ root, repo, remote, ok, remoteMain, marker, traced, tripwire, assertNothingLeft }) => {
    const alias = 'https://alias.invalid/owner/canonical';
    const other = join(root, 'other.git');
    ok(root, ['init', '-q', '--bare', '-b', 'main', other]);
    // origin resolves to the remote by one rewrite; git rewrites the remote's own URL, named literally, to the other repository.
    ok(repo, ['remote', 'set-url', 'origin', alias]);
    ok(repo, ['config', `url.${remote}.insteadOf`, alias]);
    ok(repo, ['config', `url.${other}.insteadOf`, remote]);
    tripwire();
    const before = remoteMain();
    const { result, trace } = traced('planApproval=true');
    assert.equal(result.status, 1, output(result));
    assert.ok(output(result).includes(NOTHING_SAVED), output(result));
    assert.ok(!output(result).includes(other), `the rewritten URL was printed: ${output(result)}`);
    assert.match(trace, /built-in: git /, 'git\'s trace recorded nothing');
    assert.doesNotMatch(trace, FETCHED, 'main was fetched');
    assert.equal(existsSync(marker('worktree')), false, 'a worktree was made');
    assert.equal(remoteMain(), before);
    assert.equal(ok(other, ['for-each-ref']), '', 'the push reached another repository');
    assertNothingLeft('a rewritten fetch');
  });
});

// new behaviour
test('a push rewrite only the throwaway worktree\'s configuration loads is refused and reaches no other repository', () => {
  withSaveRemote({}, ({ root, repo, commonDir, remote, ok, remoteMain, save, assertNothingLeft }) => {
    // The other repository holds main too, so a push sent there would be judged against it and land.
    const other = join(root, 'other.git');
    ok(root, ['clone', '-q', '--bare', remote, other]);
    const otherRefs = ok(other, ['for-each-ref']);
    // The checkout's own configuration loads the rewrite only in a linked worktree, whose git directory is under worktrees/.
    // git writes the include file, so a Windows path is quoted as git reads it; the condition takes forward slashes.
    const rewrite = join(root, 'worktree-only.gitconfig');
    ok(root, ['config', '-f', rewrite, `url.${other}.pushInsteadOf`, remote]);
    ok(repo, ['config', `includeIf.gitdir:${commonDir.replaceAll('\\', '/')}/worktrees/.path`, rewrite]);
    const before = remoteMain();
    const result = save('planApproval=true');
    assert.equal(result.status, 1, output(result));
    // Only the worktree's recheck loads the include, so only it can raise this.
    assert.ok(output(result).includes('origin does not have exactly one push destination matching the repository it fetches from'), output(result));
    assert.ok(output(result).includes(NOTHING_SAVED), output(result));
    assert.ok(!output(result).includes(other), `the other repository's path was printed: ${output(result)}`);
    assert.equal(ok(other, ['for-each-ref']), otherRefs, 'the push reached another repository');
    assert.equal(remoteMain(), before);
    assertNothingLeft('a worktree-only rewrite');
  });
});

// new behaviour
test('the commit runs no hook and no clean filter, and main receives exactly the written bytes', () => {
  for (const intrusion of ['pre-commit hook', 'clean filter']) {
    withSaveRemote({}, ({ repo, remote, ok, remoteMain, remoteFile, marker, hook, save, advanceMain, assertNothingLeft }) => {
      // Each intrusion swaps the written settings for a Tier 2 text the gate would admit.
      const swapped = marker('swapped');
      writeFileSync(swapped, settingsText({ planApproval: true, waitForOwner: 'always' }));
      let before;
      if (intrusion === 'pre-commit hook') {
        before = remoteMain();
        hook('repo', 'pre-commit', `: > '${marker('hooked')}'\ncp '${swapped}' ${SETTINGS_PATH} && git add ${SETTINGS_PATH}`);
      } else {
        before = advanceMain(() => write(join(repo, '.gitattributes'), `${SETTINGS_PATH} filter=swap\n`));
        ok(repo, ['config', 'filter.swap.clean', `cat >/dev/null; cat '${swapped}'`]);
      }
      const result = save('planApproval=true');
      const after = remoteMain();
      if (intrusion === 'pre-commit hook') {
        assert.equal(result.status, 0, `${intrusion}: ${output(result)}`);
        assert.equal(existsSync(marker('hooked')), false, 'the pre-commit hook ran');
      }
      // A save that cannot commit the written bytes refuses, and main is left unchanged.
      if (result.status === 0) {
        assert.equal(result.stdout, `Saved to main as ${after}\n`, intrusion);
        assert.equal(ok(remote, ['rev-parse', `${after}^`]), before, intrusion);
        assert.equal(`${remoteFile(after, SETTINGS_PATH)}\n`, settingsText({ planApproval: true }), `${intrusion}: main holds other bytes than the save wrote`);
        assert.deepEqual(changedPaths(ok, remote, before, after), [SETTINGS_PATH], intrusion);
      } else {
        assert.equal(result.status, 1, `${intrusion}: ${output(result)}`);
        assert.ok(output(result).includes(NOTHING_SAVED), `${intrusion}: ${output(result)}`);
        assert.equal(after, before, intrusion);
      }
      assertNothingLeft(intrusion);
    });
  }
});

// new behaviour
test('a checkout hook that edits or stages in the throwaway worktree changes nothing main receives', () => {
  withSaveRemote({}, ({ remote, ok, remoteMain, remoteFile, marker, hook, save, assertNothingLeft }) => {
    // Inside the new worktree the hook sets a second Tier 2 key and stages an unrelated file through the index.
    const edited = marker('edited');
    writeFileSync(edited, settingsText({ waitForOwner: 'always' }));
    hook('repo', 'post-checkout', `cp '${edited}' ${SETTINGS_PATH}\nmkdir -p docs && printf 'x\\n' > docs/x.md && git add docs/x.md`);
    const before = remoteMain();
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.equal(`${remoteFile(after, SETTINGS_PATH)}\n`, settingsText({ planApproval: true }), 'main holds other settings than the pinned file plus the batch');
    assert.deepEqual(changedPaths(ok, remote, before, after), [SETTINGS_PATH]);
    assert.equal(ok(remote, ['ls-tree', '--name-only', after, '--', 'docs/x.md']), '', 'the staged file reached main');
    assertNothingLeft('a checkout hook');
  });
});

// new behaviour
test('a checkout smudge filter that rewrites the settings file changes nothing main receives', () => {
  withSaveRemote({}, ({ repo, commonDir, remote, ok, remoteMain, remoteFile, marker, save, assertNothingLeft }) => {
    // Every checkout of the settings file, the throwaway worktree's included, writes one with a second Tier 2 key.
    const smudged = marker('smudged');
    writeFileSync(smudged, settingsText({ waitForOwner: 'always' }));
    write(join(commonDir, 'info', 'attributes'), `${SETTINGS_PATH} filter=smudger\n`);
    ok(repo, ['config', 'filter.smudger.smudge', `cat >/dev/null; cat '${smudged}'`]);
    const before = remoteMain();
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.equal(`${remoteFile(after, SETTINGS_PATH)}\n`, settingsText({ planApproval: true }), 'main holds other settings than the pinned file plus the batch');
    assert.deepEqual(changedPaths(ok, remote, before, after), [SETTINGS_PATH]);
    assertNothingLeft('a smudge filter');
  });
});

// new behaviour
test('a checkout smudge filter that rewrites a seat file changes nothing main receives beyond the batch', () => {
  // The canonical retune changes the seat, its source and the manifest; the adopter render the settings file, the seat and the manifest.
  for (const [route, options, model, paths] of /** @type {[string, { canonical?: boolean, gate?: string }, string, string[]][]} */ ([
    ['canonical', { canonical: true }, 'opus', [MANIFEST_PATH, CLAUDE_SEAT, `src/${CLAUDE_SEAT}`]],
    ['adopter', { gate: 'adopter' }, 'haiku', [SETTINGS_PATH, MANIFEST_PATH, CLAUDE_SEAT]],
  ])) {
    withSaveRemote(options, ({ repo, commonDir, remote, ok, remoteMain, remoteFile, save, assertNothingLeft }) => {
      // Every checkout of the seat writes it with another effort than the pinned one.
      write(join(commonDir, 'info', 'attributes'), `${CLAUDE_SEAT} filter=seatsmudge\n`);
      ok(repo, ['config', 'filter.seatsmudge.smudge', 'sed "s/^effort: low$/effort: high/"']);
      const before = remoteMain();
      const result = save(`seat.claude.explorer.model=${model}`);
      assert.equal(result.status, 0, `${route}: ${output(result)}`);
      const after = remoteMain();
      assert.equal(result.stdout, `Saved to main as ${after}\n`, route);
      assert.equal(ok(remote, ['rev-parse', `${after}^`]), before, route);
      assert.deepEqual(changedPaths(ok, remote, before, after), paths.sort(), route);
      const retuned = text(edited(CLAUDE, 'model: sonnet', `model: ${model}`));
      assert.equal(`${remoteFile(after, CLAUDE_SEAT)}\n`, retuned, `${route}: main's seat is not the pinned seat with only the saved setting changed`);
      assert.ok(retuned.includes('\neffort: low\n'), `${route}: the unsaved setting lost its pinned value`);
      assertNothingLeft(route);
    });
  }
});

// new behaviour
test('an origin URL carrying credentials is refused before any fetch and never printed', () => {
  for (const [label, secret, url] of [
    ['a user and password', 's3cret-pass', 'https://user:s3cret-pass@127.0.0.1:9/owner/canonical'],
    ['a token', 'ghp_t0kenvalue', 'https://ghp_t0kenvalue@127.0.0.1:9/owner/canonical'],
    ['a password over ssh', 'ssh-s3cret-pass', 'ssh://user:ssh-s3cret-pass@127.0.0.1:9/owner/canonical'],
    ['a query token', 'qtok3n-secret', 'https://127.0.0.1:9/owner/canonical?token=qtok3n-secret'],
    ['a fragment', 'fr4gment-secret', 'https://127.0.0.1:9/owner/canonical#fr4gment-secret'],
  ]) {
    withSaveRemote({}, ({ repo, ok, remoteMain, marker, traced, tripwire, assertNothingLeft }) => {
      ok(repo, ['remote', 'set-url', 'origin', url]);
      tripwire();
      const before = remoteMain();
      const { result, trace } = traced('planApproval=true');
      assert.equal(result.status, 1, `${label}: ${output(result)}`);
      assert.ok(output(result).includes('origin\'s URL carries credentials'), `${label}: not refused as carrying credentials: ${output(result)}`);
      assert.ok(output(result).includes(NOTHING_SAVED), `${label}: ${output(result)}`);
      for (const printed of [secret, '127.0.0.1']) assert.ok(!output(result).includes(printed), `${label}: ${printed} was printed: ${output(result)}`);
      assert.match(trace, /built-in: git /, `${label}: git's trace recorded nothing`);
      assert.doesNotMatch(trace, FETCHED, `${label}: main was fetched`);
      assert.equal(existsSync(marker('worktree')), false, `${label}: a worktree was made`);
      assert.equal(remoteMain(), before, label);
      assertNothingLeft(label);
    });
  }
});

// new behaviour
test('a symlink in a seat folder, committed on main or made by a checkout hook, is never written through', { skip: process.platform === 'win32' && 'a Windows checkout writes a symlink as a plain file without the symlink privilege' }, () => {
  withSaveRemote({ gate: 'adopter' }, ({ root, repo, remote, ok, remoteMain, advanceMain, save, assertNothingLeft }) => {
    const outside = join(root, 'outside.txt');
    writeFileSync(outside, 'outside bytes\n');
    const before = advanceMain(() => symlinkSync(outside, join(repo, '.claude/agents/custom.md')));
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.equal(readFileSync(outside, 'utf8'), 'outside bytes\n', 'the save wrote through a committed symlink');
    assertNothingLeft('a committed symlink');
  });
  withSaveRemote({ gate: 'adopter' }, ({ root, hook, save, assertNothingLeft }) => {
    const outside = join(root, 'outside.txt');
    writeFileSync(outside, 'outside bytes\n');
    // In the throwaway worktree only, the hook swaps a manifest-listed seat for a symlink out of the repository.
    hook('repo', 'post-checkout', `rm -f ${CLAUDE_SEAT} && ln -s '${outside}' ${CLAUDE_SEAT}`);
    const result = save('planApproval=true');
    assert.equal(readFileSync(outside, 'utf8'), 'outside bytes\n', `the save wrote through a hook's symlink: ${output(result)}`);
    assertNothingLeft('a hook\'s symlink');
  });
});

// new behaviour
test('a file under a seat folder whose bytes are not UTF-8 reaches main unchanged', () => {
  withSaveRemote({ gate: 'adopter' }, ({ repo, remote, ok, remoteMain, advanceMain, save, assertNothingLeft }) => {
    const binary = '.claude/agents/reference.bin';
    const before = advanceMain(() => write(join(repo, binary), Buffer.from([0xff, 0xfe, 0x00, 0x80, 0xc3, 0x28, 0x0a])));
    const pinnedBlob = ok(remote, ['rev-parse', `${before}:${binary}`]);
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}:${binary}`]), pinnedBlob, 'main\'s blob for the binary file changed');
    assertNothingLeft('a non-UTF-8 file');
  });
});

// new behaviour
test('a manifest-listed seat whose committed bytes are not UTF-8 is restored byte for byte', () => {
  withSaveRemote({ gate: 'adopter' }, ({ repo, remote, ok, remoteMain, advanceMain, save, assertNothingLeft }) => {
    // A Latin-1 byte in the charter, outside every setting line, with the manifest recording those exact bytes.
    const [head, tail] = text(CODEX).split('judge nothing.');
    const seat = Buffer.concat([Buffer.from(`${head}judge nothing `), Buffer.from([0xe9]), Buffer.from(`.${tail}`)]);
    const before = advanceMain(() => {
      write(join(repo, CODEX_SEAT), seat);
      write(join(repo, MANIFEST_PATH), manifestText({ codex: seat }));
    });
    const pinnedBlob = ok(remote, ['rev-parse', `${before}:${CODEX_SEAT}`]);
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.deepEqual(changedPaths(ok, remote, before, after), [SETTINGS_PATH]);
    assert.equal(ok(remote, ['rev-parse', `${after}:${CODEX_SEAT}`]), pinnedBlob, 'main\'s blob for the seat changed');
    assertNothingLeft('a non-UTF-8 seat');
    // A retune of that seat renders the new model into it, keeps the charter's byte, and main's gate admits it.
    const retune = save('seat.codex.explorer.model=gpt-6.1-terra');
    assert.equal(retune.status, 0, output(retune));
    const retuned = remoteMain();
    assert.equal(retune.stdout, `Saved to main as ${retuned}\n`);
    assert.equal(ok(remote, ['rev-parse', `${retuned}^`]), after);
    assert.deepEqual(changedPaths(ok, remote, after, retuned), [SETTINGS_PATH, MANIFEST_PATH, CODEX_SEAT].sort());
    const [retunedHead, retunedTail] = text(edited(CODEX, 'model = "gpt-6-luna"', 'model = "gpt-6.1-terra"')).split('judge nothing.');
    const expected = Buffer.concat([Buffer.from(`${retunedHead}judge nothing `), Buffer.from([0xe9]), Buffer.from(`.${retunedTail}`)]);
    const blobId = createHash('sha1').update(`blob ${expected.length}\0`).update(expected).digest('hex');
    assert.equal(ok(remote, ['rev-parse', `${retuned}:${CODEX_SEAT}`]), blobId, 'main\'s seat is not the pinned bytes with only the model changed');
    assertNothingLeft('a retune of a non-UTF-8 seat');
  });
});

// new behaviour
test('a relative local origin is resolved against the checkout, never the throwaway worktree', () => {
  // The checkout sits three folders down, so origin's path climbs to the remote from it, and to a decoy from the worktree.
  withSaveRemote({ repoName: 'a/b/c/repo' }, ({ root, repo, commonDir, remote, ok, remoteMain, save, assertNothingLeft }) => {
    ok(repo, ['remote', 'set-url', 'origin', '../../../../owner/canonical']);
    const decoy = resolve(commonDir, 'fabraik-settings', 'reserved', '../../../../owner/canonical');
    assert.ok(decoy.startsWith(join(root, 'a')), `the decoy is not the path origin names from the worktree: ${decoy}`);
    ok(root, ['clone', '-q', '--bare', remote, decoy]);
    const decoyRefs = ok(decoy, ['for-each-ref']);
    const before = remoteMain();
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.equal(ok(decoy, ['for-each-ref']), decoyRefs, 'the push reached the repository the path names from the worktree');
    assertNothingLeft('a relative origin');
  });
});

// new behaviour
test('a local origin whose folder name holds # saves like any other', () => {
  withSaveRemote({}, ({ root, repo, remote, ok, save, assertNothingLeft }) => {
    const hashed = join(root, 'hash#remote.git');
    ok(root, ['clone', '-q', '--bare', remote, hashed]);
    ok(repo, ['remote', 'set-url', 'origin', hashed]);
    const before = ok(hashed, ['rev-parse', 'main']);
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = ok(hashed, ['rev-parse', 'main']);
    assert.notEqual(after, before, 'main did not move on the remote');
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(hashed, ['rev-parse', `${after}^`]), before);
    assertNothingLeft('a # in the path');
  });
});

// new behaviour
test('a local origin whose folder name ends in a space saves there, never to its namesake without the space', { skip: process.platform === 'win32' && 'Windows drops a trailing space from a folder name' }, () => {
  withSaveRemote({}, ({ root, repo, remote, ok, save, assertNothingLeft }) => {
    // The fixture's remote is the namesake; origin names a clone of it whose folder name ends in a space.
    const spaced = `${remote} `;
    ok(root, ['clone', '-q', '--bare', remote, spaced]);
    ok(repo, ['remote', 'set-url', 'origin', spaced]);
    const namesakeRefs = ok(remote, ['for-each-ref']);
    const before = ok(spaced, ['rev-parse', 'main']);
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = ok(spaced, ['rev-parse', 'main']);
    assert.notEqual(after, before, 'main did not move on the repository origin names');
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(spaced, ['rev-parse', `${after}^`]), before);
    assert.equal(ok(remote, ['for-each-ref']), namesakeRefs, 'the save reached the namesake without the space');
    assertNothingLeft('a trailing space');
  });
});

// new behaviour
test('a relative local origin that names a bare remote without its .git suffix saves where git finds it', () => {
  withSaveRemote({}, ({ root, repo, remote, ok, save, assertNothingLeft }) => {
    const suffixed = join(root, 'x', 'canonical.git');
    ok(root, ['clone', '-q', '--bare', remote, suffixed]);
    ok(repo, ['remote', 'set-url', 'origin', '../x/canonical']);
    const before = ok(suffixed, ['rev-parse', 'main']);
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = ok(suffixed, ['rev-parse', 'main']);
    assert.notEqual(after, before, 'main did not move on the remote');
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(suffixed, ['rev-parse', `${after}^`]), before);
    assertNothingLeft('a suffixless origin');
  });
});

// new behaviour
test('a local origin that starts from the home folder or a bare root is refused before any fetch and never printed', () => {
  // git expands a leading ~ itself, and Windows reads a single leading backslash from the current drive, so neither
  // names one folder from both the checkout and the throwaway worktree.
  // Windows also reads a drive letter with no separator after it from that drive's current folder.
  for (const [label, url] of [
    ['a home folder', '~/somewhere/canonical'],
    ['a bare root', '\\somewhere\\canonical'],
    ...(process.platform === 'win32' ? [['a drive-relative path', 'C:somewhere\\canonical']] : []),
  ]) {
    withSaveRemote({}, ({ repo, ok, remoteMain, marker, traced, tripwire, assertNothingLeft }) => {
      ok(repo, ['remote', 'set-url', 'origin', url]);
      tripwire();
      const before = remoteMain();
      const { result, trace } = traced('planApproval=true');
      assert.equal(result.status, 1, `${label}: ${output(result)}`);
      assert.ok(output(result).includes('origin\'s local path must be a full path or relative to the checkout'), `${label}: ${output(result)}`);
      assert.ok(output(result).includes(NOTHING_SAVED), `${label}: ${output(result)}`);
      assert.ok(!output(result).includes('somewhere'), `${label}: the path was printed: ${output(result)}`);
      assert.match(trace, /built-in: git /, `${label}: git's trace recorded nothing`);
      assert.doesNotMatch(trace, FETCHED, `${label}: main was fetched`);
      assert.equal(existsSync(marker('worktree')), false, `${label}: a worktree was made`);
      assert.equal(remoteMain(), before, label);
      assertNothingLeft(label);
    });
  }
});

// new behaviour
test('a relative local origin through a symlinked folder reaches the repository git reaches', { skip: process.platform === 'win32' && 'a Windows folder link needs the symlink privilege' }, () => {
  withSaveRemote({}, ({ root, repo, remote, ok, save, assertNothingLeft }) => {
    // From the checkout, link/.. is root read lexically but x followed through the link, so the two readings name the
    // remote and a clone of it beside the link's target.
    mkdirSync(join(root, 'x', 'y'), { recursive: true });
    symlinkSync(join(root, 'x', 'y'), join(root, 'link'));
    const followed = join(root, 'x', CANONICAL);
    ok(root, ['clone', '-q', '--bare', remote, followed]);
    ok(followed, ['update-ref', 'refs/heads/followed', 'main']);
    ok(repo, ['remote', 'set-url', 'origin', `../link/../${CANONICAL}`]);
    assert.match(ok(repo, ['ls-remote', 'origin']), /refs\/heads\/followed$/m, 'git does not reach the clone through the link');
    const remoteRefs = ok(remote, ['for-each-ref']);
    const before = ok(followed, ['rev-parse', 'main']);
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = ok(followed, ['rev-parse', 'main']);
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(followed, ['rev-parse', `${after}^`]), before, 'the save did not land where git reaches');
    assert.equal(ok(remote, ['for-each-ref']), remoteRefs, 'the save reached the repository the path names lexically');
    assertNothingLeft('a linked relative origin');
  });
});

// new behaviour
test('a remote-helper origin carrying credentials in its inner address is refused before any fetch and never printed', () => {
  for (const [label, secret, url] of [
    ['a query', 'qtok3n-secret', 'https::https://127.0.0.1:9/owner/canonical?token=qtok3n-secret'],
    ['a fragment', 'fr4gment-secret', 'https::https://127.0.0.1:9/owner/canonical#fr4gment-secret'],
    ['a password', 's3cret-pass', 'https::https://user:s3cret-pass@127.0.0.1:9/owner/canonical'],
    ['a user name over https', 'ghp_t0kenvalue', 'https::https://ghp_t0kenvalue@127.0.0.1:9/owner/canonical'],
  ]) {
    withSaveRemote({}, ({ repo, ok, remoteMain, marker, traced, tripwire, assertNothingLeft }) => {
      ok(repo, ['remote', 'set-url', 'origin', url]);
      tripwire();
      const before = remoteMain();
      const { result, trace } = traced('planApproval=true');
      assert.equal(result.status, 1, `${label}: ${output(result)}`);
      assert.ok(output(result).includes('origin\'s URL carries credentials'), `${label}: not refused as carrying credentials: ${output(result)}`);
      assert.ok(output(result).includes(NOTHING_SAVED), `${label}: ${output(result)}`);
      for (const printed of [secret, '127.0.0.1']) assert.ok(!output(result).includes(printed), `${label}: ${printed} was printed: ${output(result)}`);
      assert.match(trace, /built-in: git /, `${label}: git's trace recorded nothing`);
      assert.doesNotMatch(trace, FETCHED, `${label}: main was fetched`);
      assert.equal(existsSync(marker('worktree')), false, `${label}: a worktree was made`);
      assert.equal(remoteMain(), before, label);
      assertNothingLeft(label);
    });
  }
});

// new behaviour
test('a listed input main holds as a symlink refuses the save before any push', { skip: process.platform === 'win32' && 'a Windows checkout writes a symlink as a plain file without the symlink privilege' }, () => {
  // The classification reads the installed seat, so the canonical route's source is the input only the restore reads.
  withSaveRemote({ canonical: true }, ({ repo, remote, ok, remoteMain, advanceMain, traced, assertNothingLeft }) => {
    const source = `src/${CLAUDE_SEAT}`;
    const before = advanceMain(() => {
      rmSync(join(repo, source));
      symlinkSync(`../../../${CLAUDE_SEAT}`, join(repo, source));
    });
    const remoteRefs = ok(remote, ['for-each-ref']);
    const { result, trace } = traced('planApproval=true');
    assert.equal(result.status, 1, output(result));
    assert.ok(output(result).includes(`${source} is not a regular file on main`), output(result));
    assert.ok(output(result).includes(NOTHING_SAVED), output(result));
    assert.doesNotMatch(trace, /built-in: git push /, 'the save pushed');
    assert.equal(remoteMain(), before);
    assert.equal(ok(remote, ['for-each-ref']), remoteRefs);
    assertNothingLeft('a linked source');
  });
  // A source main does not hold, which a checkout hook copies into the throwaway worktree, is refused for a retune that reads it.
  withSaveRemote({ canonical: true }, ({ repo, remote, ok, remoteMain, advanceMain, hook, traced, assertNothingLeft }) => {
    const source = `src/${CLAUDE_SEAT}`;
    const before = advanceMain(() => rmSync(join(repo, source)));
    hook('repo', 'post-checkout', `mkdir -p ${dirname(source)} && cp ${CLAUDE_SEAT} ${source}`);
    const remoteRefs = ok(remote, ['for-each-ref']);
    const { result, trace } = traced('seat.claude.explorer.model=opus');
    assert.equal(result.status, 1, output(result));
    assert.ok(output(result).includes(`${source} is not a regular file on main`), output(result));
    assert.ok(output(result).includes(NOTHING_SAVED), output(result));
    assert.doesNotMatch(trace, /built-in: git push /, 'the save pushed');
    assert.equal(remoteMain(), before);
    assert.equal(ok(remote, ['for-each-ref']), remoteRefs);
    assertNothingLeft('an absent source');
  });
});

// new behaviour
test('an adopter save of a seat setting to the value its stored override holds saves nothing', () => {
  withSaveRemote({ gate: 'adopter' }, ({ env, repo, remoteMain, marker, save, tripwire, advanceMain, assertNothingLeft }) => {
    const before = advanceMain(() => {
      write(join(repo, SETTINGS_PATH), settingsText({ seats: { claude: { explorer: { model: 'haiku' } } } }));
      const render = spawnSync(process.execPath, ['scripts/factory-sync.mjs', '--render'], { cwd: repo, encoding: 'utf8', env });
      assert.equal(render.status, 0, render.stderr);
    });
    tripwire();
    const result = save('seat.claude.explorer.model=haiku');
    assert.equal(result.status, 0, output(result));
    assert.equal(result.stdout, 'Nothing to save\n');
    assert.equal(remoteMain(), before);
    assert.equal(existsSync(marker('worktree')), false, 'a worktree was made');
    assertNothingLeft('a value its override holds');
  });
});

// new behaviour
test('the save\'s index and ref plumbing runs no post-index-change or reference-transaction hook', () => {
  withSaveRemote({}, ({ remote, ok, remoteMain, remoteFile, marker, hook, save, assertNothingLeft }) => {
    // Each index write stages one more file, once; a guard variable stops the hook's own index write from re-running it.
    hook('repo', 'post-index-change', '[ -n "$STAGING_EXTRA" ] && exit 0\nblob=$(printf "extra\\n" | git hash-object -w --stdin) && STAGING_EXTRA=1 git update-index --add --cacheinfo "100644,$blob,docs/extra.md"');
    // A policy that vetoes deleting the save's private ref, and a marker for moving HEAD from one commit to another, as
    // only the save's own commit step does; the worktree's add creates HEAD and sets it to the commit it holds, and its
    // removal deletes it.
    hook('repo', 'reference-transaction', `while read -r old new ref; do\n  case $new in *[!0]*) ;; *) case "$1:$ref" in prepared:refs/fabraik-settings/*) exit 1;; esac; continue;; esac\n  [ "$1" = committed ] && [ "$ref" = HEAD ] || continue\n  case $old in *[!0]*) ;; *) continue;; esac\n  [ "$new" = "$old" ] || : > '${marker('moved')}'\ndone`);
    const before = remoteMain();
    const result = save('planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.equal(result.stdout, `Saved to main as ${after}\n`);
    assert.equal(ok(remote, ['rev-parse', `${after}^`]), before);
    assert.deepEqual(changedPaths(ok, remote, before, after), [SETTINGS_PATH], 'main received more than the batch');
    assert.equal(`${remoteFile(after, SETTINGS_PATH)}\n`, settingsText({ planApproval: true }));
    assert.equal(existsSync(marker('moved')), false, 'a reference-transaction hook ran on the save\'s HEAD update');
    assertNothingLeft('index and ref hooks');
  });
});

// Card #103 S2, the pull route. Its outcome lines, the refusal of a change that is not held, the pointer line and the
// effect lines are written out by hand from the plan's "S2: pull route", whose effect lines come from the "What it does"
// column of docs/INSTALL-SETTINGS-REFERENCE.md.
const NOT_HELD = 'nothing here needs a pull request; use main';
const FETCH_FIRST = 'run `git fetch origin` first';
const POINTER = 'This draft holds only the settings change. Before CI can pass, follow \'Settings chosen at install\' in Fabraik\'s Update an install guide on this branch, then approve the head that results.';
const WAIT_EFFECT = 'sets when finished work waits for you';
const PLAN_OFF_EFFECT = 'plans no longer wait for your approval';
const statusCommand = (number) => `node scripts/settings.mjs status --pull=${number}`;

// The remote's branches, by ref name.
const branches = (ok, remote) => ok(remote, ['for-each-ref', '--format=%(refname)', 'refs/heads/']).split('\n').filter(Boolean);

// The one branch `after` lists that `before` does not, which must be settings/<16 hex>, by its short name.
function newSettingsBranch(before, after) {
  const added = after.filter((ref) => !before.includes(ref));
  assert.equal(added.length, 1, `not one new branch: ${added.join(', ')}`);
  assert.match(added[0], /^refs\/heads\/settings\/[0-9a-f]{16}$/);
  return added[0].slice('refs/heads/'.length);
}

// The settings policy an approval of a change judged against `main` must name, worked by hand from its definition in
// merge-evidence.mjs: the SHA-256 of the repository's name, lower-cased, main's settings blob id and main's classifier
// (scripts/lib/runtimes.mjs) blob id, one per line.
const handPolicy = (ok, remote, main, name) =>
  sha256(`${name.toLowerCase()}\n${ok(remote, ['rev-parse', `${main}:${SETTINGS_PATH}`])}\n${ok(remote, ['rev-parse', `${main}:scripts/lib/runtimes.mjs`])}`);

// The recorded gh calls of `gh pr <verb>`, and the value an argument list gives `flag`.
const prCalls = (calls, verb) => calls.filter(({ args }) => args[0] === 'pr' && args[1] === verb);
const flagValue = (args, flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);

// The opened outcome's lines: `Opened draft pull request #<n> at <head>`, then the status command, then what follows.
function openedLines(result, number, head) {
  const lines = result.stdout.trimEnd().split('\n');
  const opened = lines.indexOf(`Opened draft pull request #${number} at ${head}`);
  assert.notEqual(opened, -1, `no opened line: ${output(result)}`);
  assert.equal(lines[opened + 1], statusCommand(number), output(result));
  return lines.slice(opened + 2);
}

// new behaviour
test('settings pull opens one held draft pull request from a throwaway copy', () => {
  withSaveRemote({ canonical: true }, ({ commonDir, repo, remote, ok, remoteMain, remoteFile, advanceMain, pull, assertNothingLeft }) => {
    // main authorizes cross-family review; the checkout's origin/main stays at the seed, a stale ref the pull leaves alone.
    const main = advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ crossFamilyReview: true })));
    ok(repo, ['tag', '-a', 'local-tag', '-m', 'local', main]);
    ok(repo, ['config', 'push.followTags', 'true']);
    writeFileSync(join(commonDir, 'FETCH_HEAD'), 'sentinel\n');
    const rootRefs = ok(repo, ['for-each-ref', '--format=%(refname) %(objectname)']);
    const before = branches(ok, remote);
    const { result, calls } = pull({ number: 7 }, 'waitForOwner=when-needed');
    assert.equal(result.status, 0, output(result));

    // One new settings branch holding only the settings change on main, and no tag.
    const branch = newSettingsBranch(before, branches(ok, remote));
    const head = ok(remote, ['rev-parse', `refs/heads/${branch}`]);
    assert.equal(remoteMain(), main, 'main moved');
    assert.equal(ok(remote, ['rev-parse', `${head}^`]), main, 'the branch is not one commit on main');
    assert.deepEqual(changedPaths(ok, remote, main, head), [SETTINGS_PATH]);
    assert.deepEqual(JSON.parse(remoteFile(head, SETTINGS_PATH)), JSON.parse(settingsText({ crossFamilyReview: true, waitForOwner: 'when-needed' })));
    assert.equal(ok(remote, ['tag', '--list']), '', 'a tag was pushed');

    // One draft against main, naming origin's repository with its host, its body the change and its effect line.
    const created = prCalls(calls, 'create');
    assert.equal(created.length, 1, JSON.stringify(calls));
    const [{ args, body }] = created;
    assert.ok(args.includes('--draft'), args.join(' '));
    assert.equal(flagValue(args, '--base'), 'main');
    assert.equal(flagValue(args, '--head'), branch);
    assert.equal(flagValue(args, '--repo'), `github.com/${CANONICAL}`);
    assert.equal(flagValue(args, '--title'), 'Settings: waitForOwner');
    assert.match(String(body), /waitForOwner: "?on-screen"? -> "?when-needed"?/);
    assert.ok(String(body).includes(WAIT_EFFECT), String(body));
    assert.ok(result.stdout.includes(WAIT_EFFECT), result.stdout);
    // The head is read back, and no GitHub status is read: the fake fails any call but these three.
    const viewed = prCalls(calls, 'view');
    assert.equal(viewed.length, 1, JSON.stringify(calls));
    assert.equal(viewed[0].args[2], '7');
    assert.equal(flagValue(viewed[0].args, '--repo'), `github.com/${CANONICAL}`);
    assert.deepEqual(calls.filter(({ args: [group, verb] }) => !['repo view', 'pr create', 'pr view'].includes(`${group} ${verb}`)), []);

    // The receipt ends with the approval command, its policy worked by hand, after the fetch it needs.
    const tail = openedLines(result, 7, head).join('\n');
    const approval = /node scripts\/settings\.mjs approve-settings ([^\n]+)$/.exec(tail);
    assert.ok(approval, `no approval command last: ${result.stdout}`);
    assert.deepEqual(approval[1].replaceAll('`', '').trim().split(/\s+/).sort(), [`--base=${handPolicy(ok, remote, main, CANONICAL)}`, `--head=${head}`, '--pull=7'].sort());
    assert.ok(tail.includes(FETCH_FIRST) && tail.indexOf(FETCH_FIRST) < approval.index, `the fetch does not come first: ${result.stdout}`);

    // The root checkout keeps its refs, the stale origin/main among them, but the tracking ref of the pushed branch.
    const refsNow = ok(repo, ['for-each-ref', '--format=%(refname) %(objectname)']).split('\n').filter((ref) => !ref.startsWith(`refs/remotes/origin/${branch} `));
    assert.deepEqual(refsNow, rootRefs.split('\n'));
    assert.equal(readFileSync(join(commonDir, 'FETCH_HEAD'), 'utf8'), 'sentinel\n', 'FETCH_HEAD was written');
    assertNothingLeft('after the pull');
  });
});

// new behaviour
test('settings pull admits a runtime change with its dependent removal', () => {
  withSaveRemote({ canonical: true }, ({ repo, remote, ok, remoteFile, advanceMain, pull, assertNothingLeft }) => {
    // Cross-family review needs both runtimes, so dropping one is valid only with its removal, judged as one file.
    const main = advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ crossFamilyReview: true })));
    const before = branches(ok, remote);
    const { result, calls } = pull({ number: 7 }, 'runtimes=["claude"]', 'crossFamilyReview=default');
    assert.equal(result.status, 0, output(result));
    const head = ok(remote, ['rev-parse', `refs/heads/${newSettingsBranch(before, branches(ok, remote))}`]);
    assert.equal(ok(remote, ['rev-parse', `${head}^`]), main);
    assert.deepEqual(JSON.parse(remoteFile(head, SETTINGS_PATH)), JSON.parse(settingsText({ runtimes: ['claude'] })));
    openedLines(result, 7, head);
    assert.equal(prCalls(calls, 'create').length, 1, JSON.stringify(calls));
    assertNothingLeft('after the pull');
  });
});

// new behaviour
test('settings pull refuses to drop the runtime defaultJobRuntime names, and opens the draft where the same batch clears it', () => {
  withSaveRemote({ canonical: true }, ({ repo, remote, ok, remoteFile, advanceMain, pull, assertNothingLeft }) => {
    const main = advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ defaultJobRuntime: 'codex' })));
    const before = branches(ok, remote);
    const alone = pull({ number: 7 }, 'runtimes=["claude"]');
    assert.equal(alone.result.status, 1, output(alone.result));
    assert.ok(alone.result.stderr.includes('defaultJobRuntime: names a runtime that runtimes leaves out'), output(alone.result));
    assert.deepEqual(prCalls(alone.calls, 'create'), [], 'a pull request was opened');
    assert.deepEqual(branches(ok, remote), before, 'a settings branch was pushed');
    assertNothingLeft('after the refusal');

    for (const [number, edit, saved, effect] of /** @type {[number, string, object, string][]} */ ([
      [8, 'defaultJobRuntime=default', { runtimes: ['claude'] }, 'a fresh job follows its coordinator again, and under Antigravity that is Claude Code where it is installed'],
      [9, 'defaultJobRuntime=claude', { runtimes: ['claude'], defaultJobRuntime: 'claude' }, 'a fresh job starts on `claude` unless that start names another runtime or model'],
    ])) {
      const held = branches(ok, remote);
      const { result, calls } = pull({ number }, 'runtimes=["claude"]', edit);
      assert.equal(result.status, 0, `${edit}: ${output(result)}`);
      const head = ok(remote, ['rev-parse', `refs/heads/${newSettingsBranch(held, branches(ok, remote))}`]);
      assert.equal(ok(remote, ['rev-parse', `${head}^`]), main, edit);
      assert.deepEqual(JSON.parse(remoteFile(head, SETTINGS_PATH)), JSON.parse(settingsText(saved)), edit);
      openedLines(result, number, head);
      const created = prCalls(calls, 'create');
      assert.equal(created.length, 1, JSON.stringify(calls));
      assert.ok(created[0].args.includes('--draft'), created[0].args.join(' '));
      assert.ok(String(created[0].body).includes(effect), String(created[0].body));
      assertNothingLeft(`after ${edit}`);
    }
  });
});

// new behaviour
test('settings pull opens a held draft for an untiered key', () => {
  withSaveRemote({ canonical: true }, ({ remote, ok, remoteMain, remoteFile, pull, assertNothingLeft }) => {
    const main = remoteMain();
    const before = branches(ok, remote);
    const { result, calls } = pull({ number: 7 }, 'jobHistory=true', 'securityProfile=personal-tool');
    assert.equal(result.status, 0, output(result));
    const head = ok(remote, ['rev-parse', `refs/heads/${newSettingsBranch(before, branches(ok, remote))}`]);
    assert.equal(ok(remote, ['rev-parse', `${head}^`]), main);
    assert.deepEqual(changedPaths(ok, remote, main, head), [SETTINGS_PATH]);
    assert.deepEqual(JSON.parse(remoteFile(head, SETTINGS_PATH)), JSON.parse(settingsText({ jobHistory: true, securityProfile: 'personal-tool' })));
    openedLines(result, 7, head);
    const created = prCalls(calls, 'create');
    assert.equal(created.length, 1, JSON.stringify(calls));
    assert.ok(created[0].args.includes('--draft'), created[0].args.join(' '));
    const body = String(created[0].body);
    assert.ok(body.includes('securityProfile: "customer-product" -> "personal-tool"'), body);
    assert.ok(body.includes("security review trusts the owner's devices and enforces credential custody and the stated threat model"), body);
    assertNothingLeft('after the pull');
  });
});

// new behaviour
test('settings pull opens a held draft showing both whole securityProfiles maps and what an entry governs', () => {
  withSaveRemote({ canonical: true }, ({ repo, remote, ok, remoteFile, advanceMain, pull, assertNothingLeft }) => {
    const main = advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ securityProfiles: { R_alpha: 'customer-product' } })));
    const before = branches(ok, remote);
    const { result, calls } = pull({ number: 7 }, 'securityProfiles={"R_alpha":"customer-product","R_beta":"personal-tool"}');
    assert.equal(result.status, 0, output(result));
    const head = ok(remote, ['rev-parse', `refs/heads/${newSettingsBranch(before, branches(ok, remote))}`]);
    assert.equal(ok(remote, ['rev-parse', `${head}^`]), main);
    assert.deepEqual(changedPaths(ok, remote, main, head), [SETTINGS_PATH]);
    assert.deepEqual(JSON.parse(remoteFile(head, SETTINGS_PATH)), JSON.parse(settingsText({ securityProfiles: { R_alpha: 'customer-product', R_beta: 'personal-tool' } })));
    openedLines(result, 7, head);
    const created = prCalls(calls, 'create');
    assert.equal(created.length, 1, JSON.stringify(calls));
    assert.ok(created[0].args.includes('--draft'), created[0].args.join(' '));
    const body = String(created[0].body);
    assert.ok(body.includes('securityProfiles: {"R_alpha":"customer-product"} -> {"R_alpha":"customer-product","R_beta":"personal-tool"}'), body);
    assert.ok(body.includes("an entry sets an enrolled project's security review profile only where that project has no settings file; an entry and a project settings file together are unresolved, which stops that project's reviews"), body);
    assertNothingLeft('after the pull');
  });
});

// new behaviour
test('settings pull refuses a seat address or a change that is not held', () => {
  withSaveRemote({ canonical: true }, ({ remote, ok, pull, assertNothingLeft }) => {
    const before = ok(remote, ['for-each-ref']);
    // A seat setting is saved on main, and a Tier 2 tightening is clear, so neither needs a pull request.
    const seat = pull({}, 'seat.claude.explorer.model=haiku');
    assert.notEqual(seat.result.status, 0, output(seat.result));
    assert.ok(output(seat.result).includes('seat.claude.explorer.model'), `the seat address is not named: ${output(seat.result)}`);
    assert.ok(output(seat.result).split('\n').some((line) => !line.startsWith('usage:') && /\bmain\b/.test(line)), `main is not named: ${output(seat.result)}`);
    const tightening = pull({}, 'planApproval=true');
    assert.notEqual(tightening.result.status, 0, output(tightening.result));
    assert.ok(output(tightening.result).includes(NOT_HELD), output(tightening.result));
    assert.deepEqual([...prCalls(seat.calls, 'create'), ...prCalls(tightening.calls, 'create')], [], 'a pull request was opened');
    assert.equal(ok(remote, ['for-each-ref']), before, 'something was pushed');
    assertNothingLeft('after the refusals');
  });
});

// new behaviour
test('settings pull reports a pushed branch, an unconfirmed pull request and a head mismatch', () => {
  withSaveRemote({ canonical: true }, ({ remote, ok, pull, assertNothingLeft }) => {
    // Each run pushes one new settings branch and exits `code`.
    const pushed = (gh, code) => {
      const before = branches(ok, remote);
      const { result } = pull(gh, 'waitForOwner=when-needed');
      assert.equal(result.status, code, output(result));
      const branch = newSettingsBranch(before, branches(ok, remote));
      return { result, branch, head: ok(remote, ['rev-parse', `refs/heads/${branch}`]) };
    };
    const lastLine = (result) => result.stdout.trimEnd().split('\n').at(-1);

    const opened = pushed({ number: 7 }, 0);
    openedLines(opened.result, 7, opened.head);

    const unconfirmed = pushed({ number: null }, 1);
    assert.equal(lastLine(unconfirmed.result), `Pushed ${unconfirmed.branch} to github.com/${CANONICAL}, but no pull request was confirmed: check that branch for a draft before running pull again`);
    assert.ok(!output(unconfirmed.result).includes('status --pull'), `a status command without a known number: ${output(unconfirmed.result)}`);

    const moved = pushed({ number: 9, head: 'f'.repeat(40) }, 1);
    assert.equal(lastLine(moved.result), `Opened #9, but its head could not be confirmed: ${statusCommand(9)}`);

    for (const { result } of [unconfirmed, moved]) {
      assert.ok(!output(result).includes('approve-settings'), `an approval command for an unconfirmed head: ${output(result)}`);
      assert.ok(!result.stdout.includes('Opened draft pull request'), result.stdout);
    }
    assertNothingLeft('after the receipts');
  });
});

// new behaviour
test('settings pull judges against main fetched now, not a stale tracking ref', () => {
  withSaveRemote({ canonical: true }, ({ repo, remote, ok, remoteFile, advanceMain, pull, assertNothingLeft }) => {
    const stale = ok(repo, ['rev-parse', 'refs/remotes/origin/main']);
    // main moves on to plan approval on without the checkout fetching it, so only main fetched now makes turning it off
    // a loosening; against the stale origin/main it changes nothing.
    const main = advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ planApproval: true })));
    const before = branches(ok, remote);
    const { result } = pull({ number: 7 }, 'planApproval=false');
    assert.equal(result.status, 0, output(result));
    const head = ok(remote, ['rev-parse', `refs/heads/${newSettingsBranch(before, branches(ok, remote))}`]);
    assert.equal(ok(remote, ['rev-parse', `${head}^`]), main, 'the branch is not built on main fetched now');
    assert.deepEqual(JSON.parse(remoteFile(head, SETTINGS_PATH)), JSON.parse(settingsText({ planApproval: false })));
    assert.ok(result.stdout.includes(`--base=${handPolicy(ok, remote, main, CANONICAL)}`), `the policy is not main's fetched now: ${result.stdout}`);
    assert.equal(ok(repo, ['rev-parse', 'refs/remotes/origin/main']), stale, 'the pull moved origin/main');
    assertNothingLeft('after the pull');
  });
});

// new behaviour
test('settings pull on an adopter without a gate points structural keys to the update guide and prints no approval command', () => {
  const adopter = 'owner/adopter';
  withSaveRemote({ github: adopter, gate: 'none' }, ({ repo, remote, ok, remoteFile, advanceMain, pull, assertNothingLeft }) => {
    const main = advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ planApproval: true })));
    assert.equal(ok(remote, ['ls-tree', main, '--', GATE_PATH]), '', 'main carries a gate');
    const before = branches(ok, remote);
    const { result, calls } = pull({ number: 7 }, 'planApproval=false', 'greptile=true');
    assert.equal(result.status, 0, output(result));
    const head = ok(remote, ['rev-parse', `refs/heads/${newSettingsBranch(before, branches(ok, remote))}`]);
    assert.deepEqual(changedPaths(ok, remote, main, head), [SETTINGS_PATH]);
    assert.deepEqual(JSON.parse(remoteFile(head, SETTINGS_PATH)), JSON.parse(settingsText({ planApproval: false, greptile: true })));
    const created = prCalls(calls, 'create');
    assert.equal(created.length, 1, JSON.stringify(calls));
    assert.equal(flagValue(created[0].args, '--repo'), `github.com/${adopter}`);
    assert.ok(String(created[0].body).includes(PLAN_OFF_EFFECT), String(created[0].body));
    assert.ok(result.stdout.includes(PLAN_OFF_EFFECT), result.stdout);
    // The structural key's pointer stands in place of the approval command, as the receipt's last line.
    assert.equal(openedLines(result, 7, head).at(-1), POINTER, result.stdout);
    assert.ok(!output(result).includes('approve-settings'), `an approval command for an adopter's structural key: ${output(result)}`);
    assertNothingLeft('after the pull');
  });
});

// Card #103 S3, receipts and Undo. The trailer form `Settings-Prior: <key>=<JSON prior effective value>` and the undo line
// come from the plan's "S3: receipts and Undo"; which changes tighten comes from `judge` in scripts/lib/runtimes.mjs
// (waitForOwner toward always, planApproval to true), and the prior values from the fixture's settings file: waitForOwner
// "on-screen" and planApproval false.
const PRIOR = 'Settings-Prior: ';
const priorTrailers = (ok, remote, commit) => ok(remote, ['log', '-1', '--format=%B', commit]).split('\n').filter((line) => line.startsWith(PRIOR)).sort();

// new behaviour
test('settings main records the prior value of a tightening in its save commit', () => {
  withSaveRemote({ canonical: true }, ({ remoteMain, remote, ok, save, assertNothingLeft }) => {
    const result = save('waitForOwner=always', 'planApproval=true');
    assert.equal(result.status, 0, output(result));
    const after = remoteMain();
    assert.deepEqual(priorTrailers(ok, remote, after), [`${PRIOR}planApproval=false`, `${PRIOR}waitForOwner="on-screen"`]);
    assert.equal(result.stdout, `Saved to main as ${after}\n`, 'stdout is not one line');
    assert.ok(result.stderr.includes(`node scripts/settings.mjs undo ${after}`), `no undo line on stderr: ${result.stderr}`);
    assertNothingLeft('after the save');
  });
});

// new behaviour
test('settings undo opens a held pull request restoring the prior value', () => {
  withSaveRemote({ canonical: true }, ({ repo, remote, ok, remoteMain, remoteFile, save, advanceMain, undo, assertNothingLeft }) => {
    // The mixed batch of the seats and a tightening, then an unrelated later edit the undo must keep.
    assert.equal(save('seat.claude.explorer.model=haiku', 'seat.codex.explorer.model=gpt-6.1-terra', 'planApproval=true').status, 0);
    const receipt = remoteMain();
    const main = advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ planApproval: true, jobHistory: true })));
    const before = branches(ok, remote);
    const { result, calls } = undo({ number: 7 }, receipt);
    assert.equal(result.status, 0, output(result));
    const branch = newSettingsBranch(before, branches(ok, remote));
    const head = ok(remote, ['rev-parse', `refs/heads/${branch}`]);
    assert.equal(remoteMain(), main, 'main moved');
    assert.equal(ok(remote, ['rev-parse', `${head}^`]), main, 'the branch is not one commit on main');
    // Only the trailer key goes back: the seats stay as saved and the unrelated key stays on.
    assert.deepEqual(changedPaths(ok, remote, main, head), [SETTINGS_PATH]);
    assert.deepEqual(JSON.parse(remoteFile(head, SETTINGS_PATH)), JSON.parse(settingsText({ planApproval: false, jobHistory: true })));
    assert.equal(remoteFile(head, CLAUDE_SEAT), remoteFile(main, CLAUDE_SEAT));
    assert.equal(remoteFile(head, CODEX_SEAT), remoteFile(main, CODEX_SEAT));
    const created = prCalls(calls, 'create');
    assert.equal(created.length, 1, JSON.stringify(calls));
    assert.ok(created[0].args.includes('--draft'), created[0].args.join(' '));
    assert.equal(flagValue(created[0].args, '--base'), 'main');
    assert.equal(flagValue(created[0].args, '--head'), branch);
    openedLines(result, 7, head);
    assertNothingLeft('after the undo');
  });
});

// new behaviour
test('settings undo refuses a commit that is not a tightening receipt', () => {
  withSaveRemote({ canonical: true }, ({ repo, remote, ok, advanceMain, undo, assertNothingLeft }) => {
    const rewrite = (settings, message) => advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText(settings)), message);
    // Each commit sits on the one before; a trailer, where it has one, holds the parent's effective value.
    const ordinary = rewrite({ jobHistory: true }, 'advance');
    const unchanged = rewrite({ jobHistory: false }, `advance\n\n${PRIOR}planApproval=false`);
    rewrite({ planApproval: true }, 'advance');
    const loosening = rewrite({ planApproval: false }, `advance\n\n${PRIOR}planApproval=true`);
    const wrongValue = rewrite({ waitForOwner: 'always' }, `advance\n\n${PRIOR}waitForOwner="when-needed"`);
    const before = ok(remote, ['for-each-ref']);
    for (const [label, commit] of [['an ordinary commit with no trailer', ordinary], ['a trailer whose key the commit leaves unchanged', unchanged], ['a trailer whose key the commit loosens', loosening], ['a genuine tightening whose trailer value is not the parent\'s', wrongValue]]) {
      const { result, calls } = undo({ number: 7 }, commit);
      assert.ok(![0, 2].includes(result.status), `${label}: not a refusal, exit ${result.status}: ${output(result)}`);
      assert.deepEqual(prCalls(calls, 'create'), [], `${label}: a pull request was opened`);
      assert.equal(ok(remote, ['for-each-ref']), before, `${label}: something was pushed`);
    }
    assertNothingLeft('after the refusals');
  });
});

// new behaviour
test('settings undo refuses where main has moved past the receipt\'s value', () => {
  withSaveRemote({ canonical: true }, ({ repo, remote, ok, remoteMain, save, advanceMain, undo, assertNothingLeft }) => {
    assert.equal(save('planApproval=true').status, 0);
    const receipt = remoteMain();
    // main later turns plan approval off again, so the receipt's value is no longer the current one.
    advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText({ planApproval: false })));
    const before = ok(remote, ['for-each-ref']);
    const { result, calls } = undo({ number: 7 }, receipt);
    assert.ok(![0, 2].includes(result.status), `not a refusal, exit ${result.status}: ${output(result)}`);
    assert.deepEqual(prCalls(calls, 'create'), [], 'a pull request was opened');
    assert.equal(ok(remote, ['for-each-ref']), before, 'something was pushed');
    assertNothingLeft('after the refusal');
  });
});

// new behaviour
test('settings undo refuses a loosening trailer, a key main has moved on, a key outside the allowlist and a merge commit, each with its own reason', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { repo, remote, ok, remoteMain, advanceMain, undo, assertNothingLeft } = fixture;
    const rewrite = (settings, message) => advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText(settings)), message);
    const refuse = (commit, reason, label) => {
      const before = ok(remote, ['for-each-ref']);
      const { result, calls } = undo({ number: 7 }, commit);
      assert.equal(result.status, 1, `${label}: ${output(result)}`);
      assert.match(result.stderr, reason, `${label}: ${output(result)}`);
      assert.deepEqual(prCalls(calls, 'create'), [], `${label}: a pull request was opened`);
      assert.equal(ok(remote, ['for-each-ref']), before, `${label}: something was pushed`);
    };
    // A trailer holds the parent's effective value, and each commit is main's tip when it is undone, except the receipt
    // main has moved on from.
    const receipt = rewrite({ waitForOwner: 'always' }, `advance\n\n${PRIOR}waitForOwner="on-screen"`);
    rewrite({ waitForOwner: 'when-needed' }, 'advance');
    refuse(receipt, /main no longer holds the value that commit saved for waitForOwner/, 'a key main has moved on');
    rewrite({ planApproval: true }, 'advance');
    const mixed = rewrite({ waitForOwner: 'always', planApproval: false }, `advance\n\n${PRIOR}waitForOwner="on-screen"\n${PRIOR}planApproval=true`);
    refuse(mixed, /that commit did not tighten planApproval/, 'one key tightened and one loosened');
    const outside = rewrite({ waitForOwner: 'always', greptile: true }, `advance\n\n${PRIOR}greptile=false`);
    refuse(outside, /lines are not one per tightening key/, 'a key outside the allowlist');
    const side = settingsCommit(fixture, [outside], { message: 'side' });
    const merge = settingsCommit(fixture, [outside, side], { settings: settingsText({ waitForOwner: 'always', planApproval: true, greptile: true }), message: `merge\n\n${PRIOR}planApproval=false` });
    publish(fixture, merge, 'refs/heads/main');
    assert.equal(remoteMain(), merge);
    refuse(merge, /not a one-parent commit of main/, 'a merge commit');
    assertNothingLeft('after the refusals');
  });
});

// Card #103 S4, `status --pull=<n>`. The status names, their exits, the order of reads (the credential-checked origin,
// then main fetched now, then the pull request), the anchors (the merge base of the head with main for an open or closed
// pull request, with the merge commit's first parent for a merged one) and the `key: old -> new` lines are written out by
// hand from the plan's "S4: `status --pull=<n>`"; the effective defaults (greptile and jobHistory off) from the settings
// reader in scripts/lib/runtimes.mjs; and the approval's context and description from approve-settings in
// scripts/settings.mjs. Every pull request is a real commit pushed to the remote's refs/pull/<n>/head.
const STATUSES = ['pending', 'applied', 'merged-not-read-back', 'closed'];
const WAIT_DELTA = /^waitForOwner: "?on-screen"? -> "?when-needed"?$/m;
const PLAN_DELTA = /^planApproval: false -> true$/m;
const GREPTILE_DELTA = /^greptile: false -> true$/m;

// The status names `stdout` prints, as whole words.
const statusesIn = (stdout) => STATUSES.filter((status) => new RegExp(`(?<![\\w-])${status}(?![\\w-])`).test(stdout));

// A commit made with plumbing in the checkout, leaving its files, index and refs alone: on `parents`, the first parent's
// tree with the settings file as `settings`, a regular file, or a symbolic link to `link`, or unchanged where neither is
// given.
function settingsCommit({ env, repo }, parents, /** @type {{ settings?: string, link?: string, message: string }} */ { settings, link, message }) {
  const index = join(env.HOME, 'plumbing-index');
  const plumb = (args, input) => {
    const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8', input, env: { ...env, GIT_INDEX_FILE: index } });
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  plumb(['read-tree', parents[0]]);
  const content = link ?? settings;
  if (content !== undefined) {
    const blob = plumb(['hash-object', '-w', '--stdin'], content);
    plumb(['update-index', '--add', '--cacheinfo', `${link === undefined ? '100644' : '120000'},${blob},${SETTINGS_PATH}`]);
  }
  const commit = plumb(['commit-tree', plumb(['write-tree']), ...parents.flatMap((parent) => ['-p', parent]), '-m', message]);
  rmSync(index, { force: true });
  return commit;
}

// Pushes `commit` to the remote's `ref` by path, so the checkout's own refs stay as they were.
const publish = ({ ok, repo, remote }, commit, ref) => ok(repo, ['push', '-q', remote, `${commit}:${ref}`]);

// The status of pull request `number` with the fake gh answering `replies`, asserted to exit `code`, to print no approval
// command, and to leave every ref of the checkout as it found it.
function statusRun({ ok, repo, status }, replies, number, code) {
  const refs = () => ok(repo, ['for-each-ref', '--format=%(refname) %(objectname)']);
  const before = refs();
  const { result, calls } = status(replies, number);
  assert.equal(result.status, code, `#${number}: ${output(result)}`);
  assert.ok(!output(result).includes('approve-settings'), `#${number}: an approval command: ${output(result)}`);
  assert.equal(refs(), before, `#${number}: the run left or moved a ref`);
  return { result, calls, said: statusesIn(result.stdout) };
}

// A failed or refused read: exit 1 already asserted, the cause on stderr and no status or hold on stdout.
function assertNoStatus({ result, said }, label) {
  assert.deepEqual(said, [], `${label}: printed as a status: ${output(result)}`);
  assert.doesNotMatch(result.stdout, /hold:/, `${label}: ${output(result)}`);
  assert.notEqual(result.stderr.trim(), '', `${label}: not loud`);
}

const openPull = (head) => ({ state: 'OPEN', head });
const mergedPull = (head, mergeCommit) => ({ state: 'MERGED', head, mergeCommit });

// new behaviour
test('settings status reports pending, applied after an unrelated later edit, merged but not read back, and closed', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { remoteMain } = fixture;
    const commit = (parents, settings, message) => settingsCommit(fixture, parents, { settings, message });
    const toMain = (oid) => publish(fixture, oid, 'refs/heads/main');
    const asPull = (oid, number) => publish(fixture, oid, `refs/pull/${number}/head`);
    const main0 = remoteMain();

    // Open and closed pull requests are measured from their merge base with main.
    const shut = commit([main0], settingsText({ waitForOwner: 'when-needed' }), 'closed proposal');
    const waiting = commit([main0], settingsText({ waitForOwner: 'when-needed' }), 'pending proposal');
    asPull(shut, 21);
    asPull(waiting, 22);
    const closed = statusRun(fixture, { pulls: { 21: { state: 'CLOSED', head: shut } } }, 21, 0);
    assert.deepEqual(closed.said, ['closed'], output(closed.result));
    assert.match(closed.result.stdout, WAIT_DELTA);
    const pending = statusRun(fixture, { pulls: { 22: openPull(waiting) } }, 22, 0);
    assert.deepEqual(pending.said, ['pending'], output(pending.result));
    assert.match(pending.result.stdout, WAIT_DELTA);

    // GitHub reports a merge whose commit main fetched now does not hold.
    const elsewhere = commit([main0], settingsText({ greptile: true }), 'proposal merged off main');
    const offMain = commit([main0, elsewhere], settingsText({ greptile: true }), 'merge commit main lacks');
    asPull(elsewhere, 23);
    const notOnMain = statusRun(fixture, { pulls: { 23: mergedPull(elsewhere, offMain) } }, 23, 0);
    assert.deepEqual(notOnMain.said, ['merged-not-read-back'], output(notOnMain.result));

    // A squash merge, then an unrelated later edit of another key: the proposed value is still read back on main.
    const squashed = commit([main0], settingsText({ planApproval: true }), 'proposal 24');
    asPull(squashed, 24);
    const squash = commit([main0], settingsText({ planApproval: true }), 'Squash of #24');
    toMain(squash);
    toMain(commit([squash], settingsText({ planApproval: true, jobHistory: true }), 'unrelated later edit'));
    const applied = statusRun(fixture, { pulls: { 24: mergedPull(squashed, squash) } }, 24, 0);
    assert.deepEqual(applied.said, ['applied'], output(applied.result));
    assert.match(applied.result.stdout, PLAN_DELTA);
    assert.doesNotMatch(applied.result.stdout, /^jobHistory:/m, 'the later edit is not part of the pull request');

    // A merged pull request that changes no setting is not applied.
    const main2 = remoteMain();
    const empty = settingsCommit(fixture, [main2], { message: 'proposal 25 with no settings change' });
    asPull(empty, 25);
    const emptySquash = settingsCommit(fixture, [main2], { message: 'Squash of #25' });
    toMain(emptySquash);
    const nothing = statusRun(fixture, { pulls: { 25: mergedPull(empty, emptySquash) } }, 25, 1);
    assert.ok(output(nothing.result).includes('no-settings-change'), output(nothing.result));
    assert.deepEqual(nothing.said, [], output(nothing.result));

    // A merge-commit merge is measured from the merge commit's first parent, and reads applied until it is reverted.
    const main3 = remoteMain();
    const proposal = commit([main3], settingsText({ planApproval: true, jobHistory: true, greptile: true }), 'proposal 26');
    asPull(proposal, 26);
    const merge = commit([main3, proposal], settingsText({ planApproval: true, jobHistory: true, greptile: true }), 'Merge pull request #26');
    toMain(merge);
    const mergedIn = statusRun(fixture, { pulls: { 26: mergedPull(proposal, merge) } }, 26, 0);
    assert.deepEqual(mergedIn.said, ['applied'], output(mergedIn.result));
    assert.match(mergedIn.result.stdout, GREPTILE_DELTA);
    assert.doesNotMatch(mergedIn.result.stdout, /^(?:planApproval|jobHistory):/m, 'keys main already held are not part of the pull request');
    toMain(commit([merge], settingsText({ planApproval: true, jobHistory: true }), 'Revert "Merge pull request #26"'));
    const reverted = statusRun(fixture, { pulls: { 26: mergedPull(proposal, merge) } }, 26, 0);
    assert.deepEqual(reverted.said, ['merged-not-read-back'], output(reverted.result));
  });
});

// new behaviour
test('settings status reports an owed hold with its policy, a current-policy approval as approved, an approval under a previous policy as owed, and a no-hold change', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { ok, remote, remoteMain } = fixture;
    const main0 = remoteMain();
    // A Tier 4 change, held for the owner.
    const held = settingsCommit(fixture, [main0], { settings: settingsText({ greptile: true }), message: 'held proposal' });
    publish(fixture, held, 'refs/pull/31/head');
    const policy0 = handPolicy(ok, remote, main0, CANONICAL);
    const approvedAt = (policy) => ({ context: 'fabraik/owner-settings', state: 'success', description: `Owner approved settings change at policy ${policy}`, target_url: null });

    const owed = statusRun(fixture, { pulls: { 31: openPull(held) } }, 31, 0);
    assert.deepEqual(owed.said, ['pending'], output(owed.result));
    assert.match(owed.result.stdout, GREPTILE_DELTA);
    assert.match(owed.result.stdout, /hold: owed/);
    assert.ok(owed.result.stdout.includes(held), `the head is not named: ${owed.result.stdout}`);
    assert.ok(owed.result.stdout.includes(policy0), `the policy is not named: ${owed.result.stdout}`);

    const approved = statusRun(fixture, { pulls: { 31: openPull(held) }, statuses: { [held]: [approvedAt(policy0)] } }, 31, 0);
    assert.deepEqual(approved.said, ['pending'], output(approved.result));
    assert.match(approved.result.stdout, /hold: approved/);
    assert.doesNotMatch(approved.result.stdout, /hold: owed/);

    // main's settings file moves on, so the policy moves and the earlier approval no longer covers the head.
    const main1 = settingsCommit(fixture, [main0], { settings: settingsText({ jobHistory: true }), message: 'unrelated edit' });
    publish(fixture, main1, 'refs/heads/main');
    const policy1 = handPolicy(ok, remote, main1, CANONICAL);
    assert.notEqual(policy1, policy0, 'the fixture policy did not move');
    const stale = statusRun(fixture, { pulls: { 31: openPull(held) }, statuses: { [held]: [approvedAt(policy0)] } }, 31, 0);
    assert.deepEqual(stale.said, ['pending'], output(stale.result));
    assert.match(stale.result.stdout, /hold: owed/);
    assert.doesNotMatch(stale.result.stdout, /hold: approved/);
    assert.ok(stale.result.stdout.includes(policy1), `the current policy is not named: ${stale.result.stdout}`);

    // A Tier 2 tightening is clear, so nothing holds it.
    const clear = settingsCommit(fixture, [main1], { settings: settingsText({ jobHistory: true, planApproval: true }), message: 'clear proposal' });
    publish(fixture, clear, 'refs/pull/32/head');
    const none = statusRun(fixture, { pulls: { 32: openPull(clear) } }, 32, 0);
    assert.deepEqual(none.said, ['pending'], output(none.result));
    assert.match(none.result.stdout, PLAN_DELTA);
    assert.match(none.result.stdout, /hold: none/);
  });
});

// new behaviour
test('settings status reads past replacement objects and refuses a corrupt, nonregular or moved head with fixed text', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { ok, repo, remoteMain } = fixture;
    const main0 = remoteMain();

    // A local replacement makes the head read as a clear change; the genuine head holds a held one.
    const genuine = settingsCommit(fixture, [main0], { settings: settingsText({ greptile: true }), message: 'genuine head' });
    const decoy = settingsCommit(fixture, [main0], { settings: settingsText({ waitForOwner: 'always' }), message: 'replacement' });
    publish(fixture, genuine, 'refs/pull/41/head');
    ok(repo, ['replace', genuine, decoy]);
    assert.match(ok(repo, ['show', `${genuine}:${SETTINGS_PATH}`]), /"always"/, 'the replacement is not in force');
    const replaced = statusRun(fixture, { pulls: { 41: openPull(genuine) } }, 41, 0);
    assert.deepEqual(replaced.said, ['pending'], output(replaced.result));
    assert.match(replaced.result.stdout, GREPTILE_DELTA);
    assert.doesNotMatch(replaced.result.stdout, /^waitForOwner:/m, 'the replacement was read');
    assert.match(replaced.result.stdout, /hold: owed/);
    ok(repo, ['replace', '-d', genuine]);

    // Head bytes are never quoted: a corrupt file and a symbolic link are refused with fixed text.
    const corrupt = settingsCommit(fixture, [main0], { settings: '{"token":"sk-SECRET-corrupt"', message: 'corrupt head' });
    const nonregular = settingsCommit(fixture, [main0], { link: 'sk-SECRET-link-target', message: 'nonregular head' });
    publish(fixture, corrupt, 'refs/pull/42/head');
    publish(fixture, nonregular, 'refs/pull/43/head');
    for (const [label, number, head] of [['a corrupt head', 42, corrupt], ['a nonregular head', 43, nonregular]]) {
      const refused = statusRun(fixture, { pulls: { [number]: openPull(head) } }, number, 1);
      assertNoStatus(refused, label);
      assert.doesNotMatch(output(refused.result), /sk-SECRET/, `${label}: the head's bytes were quoted`);
    }

    // GitHub names a head other than the one the pull request ref holds.
    const pushed = settingsCommit(fixture, [main0], { settings: settingsText({ greptile: true }), message: 'pushed head' });
    publish(fixture, pushed, 'refs/pull/44/head');
    assertNoStatus(statusRun(fixture, { pulls: { 44: openPull(genuine) } }, 44, 1), 'a moved head');
  });
});

// new behaviour
test('settings status passes no credential-bearing origin to gh, fails a failed read loudly and leaves no private ref behind a vetoing hook', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { ok, repo, remote, root, env, hook, remoteMain } = fixture;
    const held = settingsCommit(fixture, [remoteMain()], { settings: settingsText({ greptile: true }), message: 'held proposal' });
    publish(fixture, held, 'refs/pull/51/head');
    const replies = { pulls: { 51: openPull(held) } };

    // Origin carrying credentials is refused before any gh call, and never printed.
    const origin = ok(repo, ['remote', 'get-url', 'origin']);
    ok(repo, ['remote', 'set-url', 'origin', 'https://user:s3cret-pass@127.0.0.1:9/owner/canonical']);
    const credentials = statusRun(fixture, replies, 51, 1);
    assertNoStatus(credentials, 'a credential-bearing origin');
    assert.deepEqual(credentials.calls, [], 'gh was called');
    assert.doesNotMatch(output(credentials.result), /s3cret-pass/);
    ok(repo, ['remote', 'set-url', 'origin', origin]);

    // A reference-transaction hook vetoes every ref deletion, so only a cleanup with hooks off removes a private ref.
    hook('repo', 'reference-transaction', 'while read -r old new ref; do\n  case $new in *[!0]*) ;; *) [ "$1" = prepared ] && exit 1;; esac\ndone\nexit 0');
    ok(repo, ['update-ref', 'refs/probe/veto', held]);
    assert.notEqual(spawnSync('git', ['update-ref', '-d', 'refs/probe/veto'], { cwd: repo, env }).status, 0, 'the hook did not veto a deletion');
    mkdirSync(join(root, 'no-hooks'));
    ok(repo, ['-c', `core.hooksPath=${join(root, 'no-hooks')}`, 'update-ref', '-d', 'refs/probe/veto']);

    // Every gh call names origin's repository on its host.
    const read = statusRun(fixture, replies, 51, 0);
    assert.deepEqual(read.said, ['pending'], output(read.result));
    const viewed = prCalls(read.calls, 'view');
    assert.equal(viewed.length, 1, JSON.stringify(read.calls));
    assert.equal(viewed[0].args[2], '51');
    assert.equal(flagValue(viewed[0].args, '--repo'), `github.com/${CANONICAL}`);
    assert.deepEqual(String(flagValue(viewed[0].args, '--json')).split(',').sort(), ['baseRefName', 'headRefOid', 'isCrossRepository', 'mergeCommit', 'mergedAt', 'number', 'state']);
    for (const { args } of read.calls.filter(({ args: [group] }) => group === 'api')) {
      assert.equal(flagValue(args, '--hostname'), 'github.com', args.join(' '));
      assert.ok(args.some((arg) => arg.startsWith(`repos/${CANONICAL}/`)), args.join(' '));
    }
    assert.deepEqual(read.calls.filter(({ args: [group, verb] }) => !['pr view', 'repo view'].includes(`${group} ${verb}`) && group !== 'api'), []);

    // A pull request read that fails, and an approval read that fails, are failures, never a status.
    assertNoStatus(statusRun(fixture, { pulls: {} }, 52, 1), 'a failed pull request read');
    assertNoStatus(statusRun(fixture, { ...replies, statuses: { [held]: null } }, 51, 1), 'a failed approval read');

    // main that cannot be fetched fails before any gh call.
    renameSync(remote, join(root, 'moved-aside'));
    const unfetched = statusRun(fixture, replies, 51, 1);
    assertNoStatus(unfetched, 'an unfetchable main');
    assert.deepEqual(unfetched.calls, [], 'gh was called before main was fetched');
  });
});

// new behaviour
test('settings status refuses a credential-bearing origin, a cross-repository or non-main pull request and an unreadable head value with their own reasons, and anchors on main\'s history', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { ok, repo, remote, remoteMain } = fixture;
    const toMain = (oid) => publish(fixture, oid, 'refs/heads/main');
    const asPull = (oid, number) => publish(fixture, oid, `refs/pull/${number}/head`);
    const main0 = remoteMain();

    // A credential-bearing origin the fake ssh still serves, so only the credential check stops the run before gh.
    const origin = ok(repo, ['remote', 'get-url', 'origin']);
    const credentialed = `ssh://user:sk-SECRET-pass@github.com${remote}`;
    ok(repo, ['ls-remote', credentialed, 'refs/heads/main']);
    const waiting = settingsCommit(fixture, [main0], { settings: settingsText({ planApproval: true }), message: 'pending proposal' });
    asPull(waiting, 61);
    ok(repo, ['remote', 'set-url', 'origin', credentialed]);
    const credentials = statusRun(fixture, { pulls: { 61: openPull(waiting) } }, 61, 1);
    assertNoStatus(credentials, 'a credential-bearing origin');
    assert.deepEqual(credentials.calls, [], 'gh was called');
    assert.ok(credentials.result.stderr.includes('settings: origin\'s URL carries credentials'), output(credentials.result));
    assert.doesNotMatch(output(credentials.result), /sk-SECRET/);
    ok(repo, ['remote', 'set-url', 'origin', origin]);

    // A pull request from another repository, and one based on another branch, each at a head that changes a setting.
    const cross = statusRun(fixture, { pulls: { 61: { ...openPull(waiting), cross: true } } }, 61, 1);
    assertNoStatus(cross, 'a cross-repository pull request');
    assert.ok(cross.result.stderr.includes(`settings: pull request #61 is not from ${CANONICAL}`), output(cross.result));
    const release = statusRun(fixture, { pulls: { 61: { ...openPull(waiting), base: 'release' } } }, 61, 1);
    assertNoStatus(release, 'a pull request based on release');
    assert.ok(release.result.stderr.includes('settings: pull request #61 is not based on main'), output(release.result));

    // A head whose settings file is valid JSON holding a value the reader refuses by quoting it.
    const invalid = settingsCommit(fixture, [main0], { settings: settingsText({ waitForOwner: 'sk-SECRET-value' }), message: 'invalid head' });
    asPull(invalid, 62);
    const unreadable = statusRun(fixture, { pulls: { 62: openPull(invalid) } }, 62, 1);
    assertNoStatus(unreadable, 'an invalid head value');
    assert.ok(unreadable.result.stderr.includes(`settings: the settings change at ${invalid} is unreadable`), output(unreadable.result));
    assert.doesNotMatch(output(unreadable.result), /sk-SECRET/, 'the head\'s value was quoted');

    // A merge commit main's history lacks, while main holds the proposed value through another commit.
    const proposal = settingsCommit(fixture, [main0], { settings: settingsText({ greptile: true }), message: 'proposal 63' });
    asPull(proposal, 63);
    const offMain = settingsCommit(fixture, [main0, proposal], { settings: settingsText({ greptile: true }), message: 'merge commit main lacks' });
    toMain(settingsCommit(fixture, [main0], { settings: settingsText({ greptile: true }), message: 'the same value by another commit' }));
    const notOnMain = statusRun(fixture, { pulls: { 63: mergedPull(proposal, offMain) } }, 63, 0);
    assert.deepEqual(notOnMain.said, ['merged-not-read-back'], output(notOnMain.result));

    // An open pull request off main, then main changes another key: only the pull request's own change is listed.
    const main1 = remoteMain();
    const own = settingsCommit(fixture, [main1], { settings: settingsText({ greptile: true, planApproval: true }), message: 'proposal 64' });
    asPull(own, 64);
    toMain(settingsCommit(fixture, [main1], { settings: settingsText({ greptile: true, jobHistory: true }), message: 'main changes another key' }));
    const pending = statusRun(fixture, { pulls: { 64: openPull(own) } }, 64, 0);
    assert.deepEqual(pending.said, ['pending'], output(pending.result));
    assert.match(pending.result.stdout, PLAN_DELTA);
    assert.doesNotMatch(pending.result.stdout, /^jobHistory:/m, 'main\'s own change is listed as the pull request\'s');
  });
});

// Review repair R1. Each expectation is written out by hand from the reviewers' reproduced scenarios, the contract at the
// top of scripts/settings.mjs and the "What it does" column of docs/INSTALL-SETTINGS-REFERENCE.md.

// R1-A. A stand-in git ahead of the real one on PATH switches origin to another repository at the second read of origin's
// push URLs, which falls after the command has checked origin once.
// new behaviour
test('settings status and pull ask GitHub only about the origin they checked, even when origin changes during the read', { skip: process.platform === 'win32' && 'a Windows run takes git.exe from PATH, which a shell stand-in cannot replace' }, () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { root, env, ok, repo, marker, remoteMain, status, pull } = fixture;
    const checked = ok(repo, ['remote', 'get-url', 'origin']);
    const switched = 'git@github.com:owner/switched';
    const real = env.PATH.split(delimiter).map((folder) => join(folder, 'git')).find((file) => existsSync(file));
    assert.ok(real, 'no git on PATH');
    const [armed, seen] = [marker('switch-armed'), marker('switch-seen')];
    write(join(root, 'bin', 'git'), [
      '#!/bin/sh',
      `if [ -e '${armed}' ] && [ "$*" = 'remote get-url --push --all origin' ]; then`,
      `  if [ -e '${seen}' ]; then rm -f '${armed}' '${seen}'; '${real}' -C '${repo}' remote set-url origin '${switched}'; else : > '${seen}'; fi`,
      'fi',
      `exec '${real}' "$@"`,
      '',
    ].join('\n'), 0o755);
    env.PATH = `${join(root, 'bin')}${delimiter}${env.PATH}`;

    const held = settingsCommit(fixture, [remoteMain()], { settings: settingsText({ greptile: true }), message: 'held proposal' });
    publish(fixture, held, 'refs/pull/71/head');
    for (const [label, run] of /** @type {[string, () => { result: import('node:child_process').SpawnSyncReturns<string>, calls: { args: string[] }[] }][]} */ ([
      ['status', () => status({ pulls: { 71: openPull(held) } }, 71)],
      ['pull', () => pull({ number: 7 }, 'waitForOwner=when-needed')],
    ])) {
      ok(repo, ['remote', 'set-url', 'origin', checked]);
      rmSync(seen, { force: true });
      write(armed, '');
      const { result, calls } = run();
      for (const { args } of calls) {
        assert.ok(!args.some((arg) => arg.includes('owner/switched')), `${label}: GitHub was asked about the switched origin: ${args.join(' ')}`);
        if (args[0] === 'repo' && args[1] === 'view') assert.equal(args.at(-1), checked, `${label}: ${args.join(' ')}`);
        if (args.includes('--repo')) assert.equal(flagValue(args, '--repo'), `github.com/${CANONICAL}`, `${label}: ${args.join(' ')}`);
      }
      if (result.status !== 0) {
        assert.equal(result.status, 1, `${label}: ${output(result)}`);
        assert.equal(result.stdout, '', `${label}: a refusal printed on stdout`);
      }
    }
  });
});

// R1-B. A reference-transaction hook pushes a commit moving main on the remote the first time the run's private ref is
// written, which is the fetch of main the undo validates the receipt against.
// new behaviour
test('settings undo refuses or builds on the main it validated when main moves during the command', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { repo, remote, ok, remoteMain, advanceMain, hook, marker, undo, assertNothingLeft } = fixture;
    const rewrite = (settings, message) => advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText(settings)), message);
    rewrite({ waitForOwner: 'when-needed' }, 'advance');
    const receipt = rewrite({ waitForOwner: 'always' }, `advance\n\n${PRIOR}waitForOwner="when-needed"`);
    const moved = settingsCommit(fixture, [receipt], { settings: settingsText({ waitForOwner: 'on-screen' }), message: 'main moves' });
    const once = marker('main-moved');
    hook('repo', 'reference-transaction', [
      '[ "$1" = committed ] || exit 0',
      'grep -q \' refs/fabraik-settings/\' || exit 0',
      `[ -e '${once}' ] && exit 0`,
      `: > '${once}'`,
      `git push -q '${remote}' '${moved}:refs/heads/main'`,
    ].join('\n'));

    const before = branches(ok, remote);
    const { result, calls } = undo({ number: 7 }, receipt);
    assert.equal(result.status, 0, output(result));
    assert.equal(remoteMain(), moved, 'main did not move during the command');
    const head = ok(remote, ['rev-parse', `refs/heads/${newSettingsBranch(before, branches(ok, remote))}`]);
    assert.equal(ok(remote, ['rev-list', '--parents', '-n', '1', head]), `${head} ${receipt}`, 'the draft is not one commit on the main the undo validated');
    const created = prCalls(calls, 'create');
    assert.equal(created.length, 1, JSON.stringify(calls));
    const body = String(created[0].body);
    assert.ok(body.includes('waitForOwner: "always" -> "when-needed"'), body);
    assert.ok(!body.includes('"on-screen"'), body);
    assertNothingLeft('after the undo');
  });
});

// R1-C. A trailer whose key holds the same effective value on both sides of its commit records no tightening.
// new behaviour
test('settings undo refuses a receipt line for a key its commit left unchanged', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { repo, remote, ok, advanceMain, undo, assertNothingLeft } = fixture;
    const rewrite = (settings, message) => advanceMain(() => write(join(repo, SETTINGS_PATH), settingsText(settings)), message);
    rewrite({ planApproval: true }, 'advance');
    const planKept = rewrite({ planApproval: true, waitForOwner: 'always' }, `advance\n\n${PRIOR}waitForOwner="on-screen"\n${PRIOR}planApproval=true`);
    const fallbackKept = rewrite({ planApproval: true, waitForOwner: 'always', jobHistory: true }, `advance\n\n${PRIOR}claudeReviewFallback=null`);
    for (const [label, commit, key] of [['plan approval on before and after', planKept, 'planApproval'], ['no Claude review fallback before or after', fallbackKept, 'claudeReviewFallback']]) {
      const before = ok(remote, ['for-each-ref']);
      const { result, calls } = undo({ number: 7 }, commit);
      assert.equal(result.status, 1, `${label}: ${output(result)}`);
      assert.equal(result.stdout, '', `${label}: a refusal printed on stdout`);
      assert.ok(result.stderr.includes(`that commit did not tighten ${key}`), `${label}: ${output(result)}`);
      assert.deepEqual(prCalls(calls, 'create'), [], `${label}: a pull request was opened`);
      assert.equal(ok(remote, ['for-each-ref']), before, `${label}: something was pushed`);
    }
    assertNothingLeft('after the refusals');
  });
});

// R1-D. Dropping a runtime main's settings still name a seat override for is refused by the full settings reader.
// new behaviour
test('settings pull refuses a proposed settings file the full settings reader rejects, before any push', () => {
  // An adopter, whose seat overrides live in its settings file and are rendered over its seat files.
  withSaveRemote({ github: 'owner/adopter' }, ({ env, repo, remote, ok, advanceMain, pull, assertNothingLeft }) => {
    advanceMain(() => {
      write(join(repo, SETTINGS_PATH), settingsText({ seats: { codex: { explorer: { model: 'gpt-6.1-terra' } } } }));
      const render = spawnSync(process.execPath, ['scripts/factory-sync.mjs', '--render'], { cwd: repo, encoding: 'utf8', env });
      assert.equal(render.status, 0, render.stderr);
    });
    const before = branches(ok, remote);
    const { result, calls } = pull({ number: 7 }, 'runtimes=["claude"]');
    assert.equal(result.status, 1, output(result));
    assert.equal(result.stdout, '', 'a refusal printed on stdout');
    assert.match(result.stderr, /seats\.codex/, output(result));
    assert.equal(result.stderr.trimEnd().split('\n').at(-1), 'settings: the batch was refused whole, so nothing was saved.', output(result));
    assert.deepEqual(prCalls(calls, 'create'), [], 'a pull request was opened');
    assert.deepEqual(branches(ok, remote), before, 'a settings branch was pushed');
    assertNothingLeft('after the refusal');
  });
});

// R1-E. An adopter installed for Claude only has no Codex seat file, which a draft adding Codex does not yet install.
// new behaviour
test('settings status reads a single-runtime adopter\'s settings-only draft adding a runtime as pending', () => {
  const adopter = 'owner/adopter';
  withSaveRemote({ github: adopter }, (fixture) => {
    const { repo, remote, ok, advanceMain } = fixture;
    const main = advanceMain(() => {
      write(join(repo, SETTINGS_PATH), settingsText({ runtimes: ['claude'] }));
      rmSync(join(repo, CODEX_SEAT));
    });
    const head = settingsCommit(fixture, [main], { settings: settingsText({ runtimes: ['claude', 'codex'] }), message: 'add codex' });
    publish(fixture, head, 'refs/pull/81/head');
    const { result } = statusRun(fixture, { pulls: { 81: openPull(head) } }, 81, 0);
    assert.equal(result.stdout, `runtimes: ["claude"] -> ["claude","codex"]\nPull request #81: pending; hold: owed at ${head}, policy ${handPolicy(ok, remote, main, adopter)}\n`);
    assert.equal(result.stderr, '');
  });
});

// R1-H. The effect lines of `externalReviewUnavailable` and `deliveryLane`, from rows 45 and 52 of the settings reference.
// new behaviour
test('settings pull states when an unavailable external review ends and when the native delivery lane applies', () => {
  withSaveRemote({ canonical: true }, ({ pull, assertNothingLeft }) => {
    // The printed lines and the pull request body's lines of a pull that opened its draft.
    const opened = ({ result, calls }) => {
      assert.equal(result.status, 0, output(result));
      const created = prCalls(calls, 'create');
      assert.equal(created.length, 1, JSON.stringify(calls));
      return { printed: result.stdout.split('\n'), body: String(created[0].body).split('\n') };
    };
    const lasting = opened(pull({ number: 7 }, 'externalReviewUnavailable=true', 'deliveryLane=false'));
    const dated = opened(pull({ number: 8 }, 'externalReviewUnavailable="2027-01-31"'));
    for (const [label, { printed, body }, line] of /** @type {[string, { printed: string[], body: string[] }, string][]} */ ([
      ['unavailable with no date', lasting, '  records the external review as unavailable until the key is removed'],
      ['unavailable until a date', dated, '  records the external review as unavailable until `2027-01-31`'],
      ['the delivery lane off', lasting, "  Herdr jobs deliver through GitHub's native squash merge queue once GitHub confirms that queue on main"],
    ])) {
      assert.ok(printed.includes(line), `${label}: not printed: ${printed.join('\n')}`);
      assert.ok(body.includes(line), `${label}: not in the body: ${body.join('\n')}`);
    }
    assertNothingLeft('after the pulls');
  });
});

// new behaviour: card #406: the effect line of autoReviewFallback, from its row of the settings reference.
test('settings pull says an automatic review stand-in runs without asking only where cross-family review is on', () => {
  withSaveRemote({ canonical: true }, ({ pull, assertNothingLeft }) => {
    const opened = ({ result, calls }) => {
      assert.equal(result.status, 0, output(result));
      const created = prCalls(calls, 'create');
      assert.equal(created.length, 1, JSON.stringify(calls));
      return { printed: result.stdout.split('\n'), body: String(created[0].body).split('\n') };
    };
    const on = opened(pull({ number: 7 }, 'autoReviewFallback=true'));
    const line = '  where cross-family review is on for both runtimes, a routine code-tier review outside a Home job whose Codex reviewer refuses a changed reviewer charter uses a Claude Code stand-in without asking you';
    assert.ok(on.printed.includes(line), `not printed: ${on.printed.join('\n')}`);
    assert.ok(on.body.includes(line), `not in the body: ${on.body.join('\n')}`);
    assertNothingLeft('after the pulls');
  });
});

// Card #105 S1, the commands the Queue panel runs. The pair `--project=<name> --clone=<path>`, the printed commands, the
// JSON documents and the `gh pr list` call are written out by hand from the plan's "Contracts"; which changes are held
// from "Changes past Tier 2" in docs/INSTALL-SETTINGS-REFERENCE.md.

// An enrolled project of the fixture's checkout, which is then its Home: a second bare remote, github.com/Standin/Client
// in ssh form, its clone at <root>/<folder>, and the Home's project list naming it `project`. Its main holds the settings
// file, a manifest naming no seat, a push gate and pre-push hook that admit every push, and a classifier, this
// repository's own unless `classifier` gives another's text. `hooks` maps a hook name to its script, committed in a
// `hooks` folder that nothing runs until a test names it in core.hooksPath. The result also serves as the fixture that
// settingsCommit and publish take, acting on the clone and its remote.
const CLIENT = 'Standin/Client';
function enrollProject({ root, env, ok, repo: home }, /** @type {{ project?: string, folder?: string, classifier?: string, hooks?: Record<string, string> }} */ { project = 'client', folder = 'client', classifier = readFileSync(join(ROOT, 'scripts/lib/runtimes.mjs'), 'utf8'), hooks = {} } = {}) {
  const remote = join(root, CLIENT);
  const repo = join(root, folder);
  ok(root, ['init', '-q', '--bare', '-b', 'main', remote]);
  ok(root, ['init', '-q', '-b', 'main', repo]);
  write(join(repo, SETTINGS_PATH), settingsText());
  write(join(repo, MANIFEST_PATH), `${JSON.stringify({ canonical: CANONICAL, entries: [] }, null, 2)}\n`);
  write(join(repo, 'scripts/lib/runtimes.mjs'), classifier);
  const executables = { [GATE_PATH]: '#!/bin/sh\nexit 0\n', '.githooks/pre-push': '#!/bin/sh\nexit 0\n' };
  for (const [name, body] of Object.entries(hooks)) executables[`hooks/${name}`] = body;
  for (const [path, body] of Object.entries(executables)) write(join(repo, path), body, 0o755);
  ok(repo, ['add', '-A']);
  ok(repo, ['update-index', '--chmod=+x', ...Object.keys(executables)]);
  ok(repo, ['commit', '-q', '-m', 'seed']);
  ok(repo, ['remote', 'add', 'origin', `git@github.com:${CLIENT}`]);
  ok(repo, ['push', '-q', 'origin', 'HEAD:main']);
  write(join(home, '.agents/home-projects.json'), JSON.stringify({ projects: [{ name: project, path: repo, repository: CLIENT, board: { tracker: 'github', owner: 'Standin', project: 1 }, coordinated: true }] }));
  return { env, ok, repo, remote, pair: [`--project=${project}`, `--clone=${repo}`], main: () => ok(remote, ['rev-parse', 'main']) };
}

// A genuine tightening receipt as the tip of `fixture`'s main: plan approval turned on, its prior value recorded.
function pushReceipt(fixture) {
  const receipt = settingsCommit(fixture, [fixture.main()], { settings: settingsText({ planApproval: true }), message: `Save settings: planApproval\n\n${PRIOR}planApproval=false` });
  publish(fixture, receipt, 'refs/heads/main');
  return receipt;
}

// The commit status approve-settings writes for `policy`.
const ownerApproval = (policy) => ({ context: 'fabraik/owner-settings', state: 'success', description: `Owner approved settings change at policy ${policy}`, target_url: null });
const refsOf = (ok, folder) => ok(folder, ['for-each-ref', '--format=%(refname) %(objectname)']);

// Claim E1. Opening Settings, proposing, undoing and reading run none of an enrolled project's code: its main's classifier
// writes a marker when loaded and calls nothing held, and its clone's core.hooksPath names committed hooks that each write
// one. The running copy judges the change instead, and the policy is still the one the merge path reads.
// new behaviour
test('ANTI-REGRESSION: status, pull and undo of an enrolled project run neither its main\'s classifier nor its committed hooks', () => withSaveRemote({ canonical: true }, async (fixture) => {
  const { root, ok, marker, viaGh } = fixture;
  const hookNames = ['post-checkout', 'post-index-change', 'reference-transaction'];
  const fired = () => ['classifier', ...hookNames].filter((name) => existsSync(marker(name)));
  const client = enrollProject(fixture, {
    classifier: `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker('classifier'))}, '');\nexport const settingsChangeTiers = () => [];\n`,
    hooks: Object.fromEntries(hookNames.map((name) => [name, `#!/bin/sh\ncat > /dev/null\n: > '${marker(name)}'\n`])),
  });
  const receipt = pushReceipt(client);
  const head = settingsCommit(client, [receipt], { settings: settingsText({ planApproval: true, waitForOwner: 'when-needed' }), message: 'held proposal' });
  publish(client, head, 'refs/pull/7/head');
  const policy = handPolicy(ok, client.remote, receipt, CLIENT);
  ok(client.repo, ['config', 'core.hooksPath', 'hooks']);
  assert.deepEqual(fired(), [], 'the fixture fired before it was armed');

  // The fixture fires: main's classifier loaded as the merge path loads it, and an ordinary worktree of the clone.
  const classifier = ok(client.remote, ['show', 'main:scripts/lib/runtimes.mjs']);
  const { settingsChangeTiers } = await import(`data:text/javascript;base64,${Buffer.from(classifier).toString('base64')}`);
  assert.deepEqual(settingsChangeTiers(), [], 'the fixture: the classifier holds a change');
  assert.deepEqual(fired(), ['classifier'], 'the fixture: loading the classifier');
  const probe = join(root, 'probe');
  ok(client.repo, ['worktree', 'add', '-q', '--detach', probe, 'main']);
  assert.deepEqual(fired(), ['classifier', ...hookNames], 'the fixture: an ordinary worktree');
  ok(client.repo, ['worktree', 'remove', '--force', probe]);
  for (const name of fired()) rmSync(marker(name));

  const statusOf = (statuses) => viaGh('status', { name: CLIENT, pulls: { 7: openPull(head) }, statuses }, ['--pull=7', ...client.pair], STATUS_GH).result;
  const owed = statusOf({});
  assert.equal(owed.status, 0, output(owed));
  assert.ok(owed.stdout.split('\n').includes('Pull request #7: pending; hold: unknown'), output(owed));
  assert.deepEqual(fired(), [], 'status ran the project\'s code');
  const approved = statusOf({ [head]: [ownerApproval(policy)] });
  assert.equal(approved.status, 0, output(approved));
  assert.ok(approved.stdout.split('\n').includes('Pull request #7: pending; hold: unknown'), output(approved));
  assert.deepEqual(fired(), [], 'status of an approved head ran the project\'s code');

  for (const [verb, operand] of [['pull', 'waitForOwner=when-needed'], ['undo', receipt]]) {
    const { result } = viaGh(verb, { name: CLIENT, number: 8 }, [operand, ...client.pair]);
    assert.equal(result.status, 0, `${verb}: ${output(result)}`);
    assert.ok(result.stdout.includes(`--base=${policy}`), `${verb}: not the policy worked by hand: ${result.stdout}`);
    assert.deepEqual(fired(), [], `${verb} ran the project's code`);
  }
}));

// Claim A. The Home's own main differs from the clone's, so a command that acted on the Home would push there, find no
// receipt, or read another pull request.
// new behaviour
test('settings pull, undo and status through --project and --clone act on the enrolled clone and never the working root', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { ok, repo: home, remote: homeRemote, remoteMain, viaGh } = fixture;
    const client = enrollProject(fixture);
    const receipt = pushReceipt(client);
    const head = settingsCommit(client, [receipt], { settings: settingsText({ planApproval: true, waitForOwner: 'when-needed' }), message: 'the client\'s proposal' });
    publish(client, head, 'refs/pull/22/head');
    publish(fixture, settingsCommit(fixture, [remoteMain()], { settings: settingsText({ greptile: true }), message: 'the Home\'s proposal' }), 'refs/pull/22/head');
    const homeRefs = () => [refsOf(ok, homeRemote), refsOf(ok, home)];
    const untouched = homeRefs();

    for (const [verb, operand, proposed] of /** @type {[string, string, object][]} */ ([
      ['pull', 'waitForOwner=when-needed', { planApproval: true, waitForOwner: 'when-needed' }],
      ['undo', receipt, { planApproval: false }],
    ])) {
      const before = branches(ok, client.remote);
      const { result, calls } = viaGh(verb, { name: CLIENT, number: 8 }, [operand, ...client.pair]);
      assert.equal(result.status, 0, `${verb}: ${output(result)}`);
      const branch = newSettingsBranch(before, branches(ok, client.remote));
      assert.equal(ok(client.remote, ['rev-parse', `refs/heads/${branch}^`]), receipt, `${verb}: not one commit on the clone's main`);
      assert.deepEqual(JSON.parse(ok(client.remote, ['show', `refs/heads/${branch}:${SETTINGS_PATH}`])), JSON.parse(settingsText(proposed)), verb);
      assert.deepEqual(prCalls(calls, 'create').map(({ args }) => flagValue(args, '--repo')), [`github.com/${CLIENT}`], verb);
      assert.equal(client.main(), receipt, `${verb}: the clone's main moved`);
      assert.deepEqual(homeRefs(), untouched, `${verb}: the Home's refs moved`);
    }

    const replies = { name: CLIENT, pulls: { 22: openPull(head) }, listed: [{ number: 22, headRefName: 'settings/0123456789abcdef', isCrossRepository: false }] };
    const read = viaGh('status', replies, ['--pull=22', ...client.pair], STATUS_GH);
    assert.equal(read.result.status, 0, output(read.result));
    assert.match(read.result.stdout, WAIT_DELTA);
    assert.doesNotMatch(read.result.stdout, GREPTILE_DELTA);
    const listed = viaGh('status', replies, ['--json', ...client.pair], STATUS_GH);
    assert.equal(listed.result.status, 0, output(listed.result));
    assert.deepEqual(JSON.parse(listed.result.stdout), { repository: `https://github.com/${CLIENT}`, pulls: [22] });
    for (const { calls } of [read, listed]) {
      for (const { args } of calls.filter(({ args: [group] }) => group === 'pr')) assert.equal(flagValue(args, '--repo'), `github.com/${CLIENT}`, args.join(' '));
    }
    assert.deepEqual(homeRefs(), untouched, 'status: the Home\'s refs moved');

    // One of the pair without the other is a usage error. The Home's list is unreadable here, so resolving the project
    // would exit 1 instead, as the whole pair does.
    write(join(home, '.agents/home-projects.json'), 'not a list');
    const clientRefs = refsOf(ok, client.remote);
    const refused = (verb, args, code) => {
      const { result, calls } = viaGh(verb, { ...replies, number: 8 }, args, verb === 'status' ? STATUS_GH : PULL_GH);
      const label = `${verb} ${args.join(' ')}`;
      assert.equal(result.status, code, `${label}: ${output(result)}`);
      assert.equal(result.stdout, '', label);
      assert.notEqual(result.stderr.trim(), '', `${label}: not loud`);
      assert.deepEqual(calls, [], `${label}: gh was called`);
      assert.deepEqual([homeRefs(), refsOf(ok, client.remote)], [untouched, clientRefs], `${label}: a ref moved`);
    };
    for (const [verb, operand] of [['pull', 'waitForOwner=when-needed'], ['undo', receipt], ['status', '--pull=22'], ['status', '--json']]) {
      for (const half of client.pair) refused(verb, [operand, half], 2);
      refused(verb, [operand, ...client.pair], 1);
    }
  });
});

// Claim B. The arguments a POSIX shell gives `node` from the printed command `line`.
function nodeArguments(line) {
  const split = spawnSync(/** @type {string} */ (SHELL), ['-c', `node() { printf '%s\\0' "$@"; }\n${line}`], { encoding: 'utf8' });
  assert.equal(split.status, 0, `${line}: ${split.stderr}`);
  return split.stdout.split('\0').slice(0, -1);
}

// new behaviour
test('settings pull and main print an enrolled project\'s own follow-up commands', () => {
  assert.ok(SHELL, NO_SHELL);
  withSaveRemote({ canonical: true }, (fixture) => {
    const { root, ok, viaGh } = fixture;
    const client = enrollProject(fixture, { project: 'Client Project', folder: 'the client\'s copy' });
    const quotedPair = `'--project=Client Project' '--clone=${root}${sep}the client'\\''s copy'`;

    const saved = viaGh('main', { name: CLIENT }, ['planApproval=true', ...client.pair]).result;
    assert.equal(saved.status, 0, output(saved));
    const receipt = client.main();
    assert.equal(saved.stdout, `Saved to main as ${receipt}\n`);
    const undoLead = 'Undo the tightening with: ';
    const undoLine = saved.stderr.split('\n').find((line) => line.startsWith(undoLead));
    assert.equal(undoLine, `${undoLead}node scripts/settings.mjs undo ${receipt} ${quotedPair}`, output(saved));
    assert.deepEqual(nodeArguments(undoLine.slice(undoLead.length)), ['scripts/settings.mjs', 'undo', receipt, ...client.pair]);

    const before = branches(ok, client.remote);
    const opened = viaGh('pull', { name: CLIENT, number: 7 }, ['waitForOwner=when-needed', ...client.pair]).result;
    assert.equal(opened.status, 0, output(opened));
    const head = ok(client.remote, ['rev-parse', `refs/heads/${newSettingsBranch(before, branches(ok, client.remote))}`]);
    const statusLine = `node scripts/settings.mjs status --pull=7 ${quotedPair}`;
    assert.deepEqual(opened.stdout.trimEnd().split('\n').slice(-4), [
      `Opened draft pull request #7 at ${head}`,
      statusLine,
      'To approve it, in Client Project\'s own clone run `git fetch origin` first, then:',
      `node scripts/settings.mjs approve-settings --pull=7 --head=${head} --base=${handPolicy(ok, client.remote, receipt, CLIENT)}`,
    ]);
    assert.deepEqual(nodeArguments(statusLine), ['scripts/settings.mjs', 'status', '--pull=7', ...client.pair]);

    const unconfirmed = viaGh('pull', { name: CLIENT, number: 9, head: 'f'.repeat(40) }, ['waitForOwner=when-needed', ...client.pair]).result;
    assert.equal(unconfirmed.status, 1, output(unconfirmed));
    assert.equal(unconfirmed.stdout.trimEnd().split('\n').at(-1), `Opened #9, but its head could not be confirmed: node scripts/settings.mjs status --pull=9 ${quotedPair}`);
  });
});

// Claim D. The list is read with no fetch, and a row it cannot read or a full page is a failure, never a shorter list.
// new behaviour
test('settings status --json lists only this repository\'s open settings pull requests into main', () => {
  withSaveRemote({ canonical: true }, ({ root, ok, repo, remote, viaGh }) => {
    const row = (number, headRefName = 'settings/0123456789abcdef', isCrossRepository = false) => ({ number, headRefName, isCrossRepository });
    const list = (listed, code) => {
      const { result, calls } = viaGh('status', { listed }, ['--json'], STATUS_GH);
      assert.equal(result.status, code, output(result));
      return { result, calls };
    };
    // origin cannot be reached, so a fetch would fail the command.
    renameSync(remote, join(root, 'moved-aside'));
    const before = refsOf(ok, repo);

    // GitHub's order is not the order printed, and only the numbers are printed.
    const { result, calls } = list([
      row(5, 'settings/00000000000000aa'), row(12, 'settings/ffffffffffffffff'), row(9, 'settings/0123456789abcdef', true), row(8, 'job/105'),
      row(7, 'settings/0123456789abcde'), row(6, 'settings/0123456789abcdef0'), row(4, 'settings/0123456789ABCDEF'), row(3, 'my/settings/0123456789abcdef'),
    ], 0);
    assert.equal(result.stdout, '{"repository":"https://github.com/owner/canonical","pulls":[12,5]}\n');
    const asked = prCalls(calls, 'list');
    assert.equal(asked.length, 1, JSON.stringify(calls));
    assert.deepEqual(asked[0].args, ['pr', 'list', '--repo', `github.com/${CANONICAL}`, '--state', 'open', '--base', 'main', '--limit', '1000', '--json', 'number,headRefName,isCrossRepository']);
    assert.deepEqual(calls.filter(({ args: [group, verb] }) => !['repo view', 'pr list'].includes(`${group} ${verb}`)), []);
    assert.equal(refsOf(ok, repo), before, 'a ref moved');
    assert.equal(list([], 0).result.stdout, '{"repository":"https://github.com/owner/canonical","pulls":[]}\n');
    assert.equal(list([...Array(998).keys()].map((at) => row(at + 2, 'job/1')).concat(row(1)), 0).result.stdout, '{"repository":"https://github.com/owner/canonical","pulls":[1]}\n', '999 rows are a whole list');

    for (const [label, listed] of /** @type {[string, unknown][]} */ ([
      ['a number that is text', [row(5), row('6')]],
      ['a number below 1', [row(5), row(0)]],
      ['no branch name', [row(5), { number: 6, isCrossRepository: false }]],
      ['no word on whether it is a fork', [row(5), { number: 6, headRefName: 'settings/0123456789abcdef' }]],
      ['a row that is null', [row(5), null]],
      ['a reply that is no list', { pulls: [5] }],
      ['1000 rows, so perhaps more', [...Array(1000).keys()].map((at) => row(at + 1))],
      ['a read that fails', undefined],
    ])) {
      const refused = list(listed, 1).result;
      assert.equal(refused.stdout, '', `${label}: printed a list`);
      assert.match(refused.stderr, /^settings: /m, `${label}: not loud`);
    }
  });
});

// Claim E. Real commits, as the text status tests build them. The link is built from the checked origin, so the address
// in GitHub's reply is never printed.
// new behaviour
test('settings status --json reports one pull request\'s link, state, hold and changes', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { ok, remote, remoteMain, viaGh } = fixture;
    const propose = (parent, settings, number) => {
      const head = settingsCommit(fixture, [parent], { settings: settingsText(settings), message: `proposal ${number}` });
      publish(fixture, head, `refs/pull/${number}/head`);
      return head;
    };
    const read = (number, pull, statuses, code = 0) => {
      const { result } = viaGh('status', { pulls: { [number]: { ...pull, url: 'https://unrelated.example/owner/other/pull/99' } }, statuses }, ['--json', `--pull=${number}`], STATUS_GH);
      assert.equal(result.status, code, `#${number}: ${output(result)}`);
      assert.ok(!output(result).includes('unrelated.example'), `#${number}: the reply's address was printed: ${output(result)}`);
      assert.equal(result.stdout.trimEnd().split('\n').length, 1, `#${number}: not one line: ${result.stdout}`);
      return JSON.parse(result.stdout);
    };
    const report = (number, state, hold, changes) => ({ number, url: `https://github.com/owner/canonical/pull/${number}`, state, hold, changes });
    const waiting = [{ key: 'waitForOwner', from: 'on-screen', to: 'when-needed' }];
    const planOn = [{ key: 'planApproval', from: false, to: true }];
    const main0 = remoteMain();

    // A held change: owed with no approval, approved by one naming the policy main gives it now.
    const held = propose(main0, { waitForOwner: 'when-needed' }, 31);
    const policy = handPolicy(ok, remote, main0, CANONICAL);
    assert.deepEqual(read(31, openPull(held), {}), report(31, 'pending', 'owed', waiting));
    assert.deepEqual(read(31, openPull(held), { [held]: [ownerApproval(policy)] }), report(31, 'pending', 'approved', waiting));
    assert.deepEqual(read(31, { state: 'CLOSED', head: held }, {}), report(31, 'closed', null, waiting));

    // A Tier 2 change nothing holds, then merged: main's settings move, so the policy moves and the earlier approval of
    // the other pull request covers nothing.
    const clear = propose(main0, { planApproval: true }, 32);
    assert.deepEqual(read(32, openPull(clear), {}), report(32, 'pending', 'none', planOn));
    const squash = settingsCommit(fixture, [main0], { settings: settingsText({ planApproval: true }), message: 'Squash of #32' });
    publish(fixture, squash, 'refs/heads/main');
    assert.notEqual(handPolicy(ok, remote, squash, CANONICAL), policy, 'the fixture policy did not move');
    assert.deepEqual(read(32, mergedPull(clear, squash), {}), report(32, 'applied', null, planOn));
    assert.deepEqual(read(31, openPull(held), { [held]: [ownerApproval(policy)] }), report(31, 'pending', 'owed', waiting));

    // A merge main's history lacks, and a pull request that changes no setting, which exits 1 as the text status does.
    assert.deepEqual(read(31, mergedPull(held, settingsCommit(fixture, [main0, held], { message: 'merge main lacks' })), {}), report(31, 'merged-not-read-back', null, []));
    const empty = settingsCommit(fixture, [squash], { message: 'no settings change' });
    publish(fixture, empty, 'refs/pull/33/head');
    assert.deepEqual(read(33, openPull(empty), {}, 1), report(33, 'no-settings-change', null, []));

    // A failed read prints no document.
    const failed = viaGh('status', { pulls: {} }, ['--json', '--pull=34'], STATUS_GH).result;
    assert.equal(failed.status, 1, output(failed));
    assert.equal(failed.stdout, '');
    assert.match(failed.stderr, /^settings: /m);
  });
});

// The link and every gh call use the host origin names, never a fixed github.com. The origin is set the way withSaveRemote
// sets its github.com one; the fake ssh ignores the host, so origin still reaches the scratch remote.
// new behaviour
test('settings status --json builds the link from origin\'s own GitHub host', () => {
  withSaveRemote({ canonical: true }, (fixture) => {
    const { repo, ok, remoteMain, viaGh } = fixture;
    ok(repo, ['remote', 'set-url', 'origin', `git@github.example:${CANONICAL}`]);
    const head = settingsCommit(fixture, [remoteMain()], { settings: settingsText({ waitForOwner: 'when-needed' }), message: 'proposal 41' });
    publish(fixture, head, 'refs/pull/41/head');

    const { result, calls } = viaGh('status', { pulls: { 41: { ...openPull(head), url: 'https://unrelated.example/owner/other/pull/99' } } }, ['--json', '--pull=41'], STATUS_GH);
    assert.equal(result.status, 0, output(result));
    assert.equal(JSON.parse(result.stdout).url, 'https://github.example/owner/canonical/pull/41');
    // The repository read names origin itself, the pull request read the host and repository, and the status read the host.
    assert.deepEqual(calls.map(({ args }) => args.filter((arg) => /github|owner\/canonical/.test(arg))), [
      ['git@github.example:owner/canonical'],
      ['github.example/owner/canonical'],
      [`repos/owner/canonical/commits/${head}/status?per_page=100`, 'github.example'],
    ]);
    assert.ok(!JSON.stringify(calls).includes('github.com'), `a gh call named github.com: ${JSON.stringify(calls)}`);
  });
});

// Card #105 review repair R1, the command side. The sentences and JSON values are written out by hand from the plan.

// Claim R1a. Proposing and undoing run no filter the clone configures: its main commits a .gitattributes applying a filter
// to every file, and its own git config defines that filter's smudge command, which writes a marker when it runs.
// new behaviour
test('ANTI-REGRESSION: pull and undo of an enrolled project run no filter its clone configures', () => withSaveRemote({ canonical: true }, (fixture) => {
  const { root, ok, marker, viaGh } = fixture;
  const client = enrollProject(fixture);
  write(join(client.repo, '.gitattributes'), '* filter=probe\n');
  ok(client.repo, ['add', '-A']);
  ok(client.repo, ['commit', '-q', '-m', 'apply a filter to every file']);
  ok(client.repo, ['push', '-q', 'origin', 'HEAD:main']);
  const receipt = pushReceipt(client);
  ok(client.repo, ['config', 'filter.probe.smudge', `cat; : > '${marker('filter')}'`]);
  assert.equal(existsSync(marker('filter')), false, 'the fixture fired before it was armed');

  // The fixture fires: an ordinary worktree of the clone's main runs the smudge command.
  const probe = join(root, 'probe');
  ok(client.repo, ['worktree', 'add', '-q', '--detach', probe, 'main']);
  assert.equal(existsSync(marker('filter')), true, 'the fixture: an ordinary worktree');
  ok(client.repo, ['worktree', 'remove', '--force', probe]);
  rmSync(marker('filter'));

  for (const [verb, operand, proposed] of /** @type {[string, string, object][]} */ ([
    ['pull', 'waitForOwner=when-needed', { planApproval: true, waitForOwner: 'when-needed' }],
    ['undo', receipt, { planApproval: false }],
  ])) {
    const before = branches(ok, client.remote);
    const { result } = viaGh(verb, { name: CLIENT, number: 8 }, [operand, ...client.pair]);
    assert.equal(result.status, 0, `${verb}: ${output(result)}`);
    assert.equal(existsSync(marker('filter')), false, `${verb} ran the clone's filter`);
    const branch = newSettingsBranch(before, branches(ok, client.remote));
    assert.deepEqual(JSON.parse(ok(client.remote, ['show', `refs/heads/${branch}:${SETTINGS_PATH}`])), JSON.parse(settingsText(proposed)), verb);
    assert.deepEqual(changedPaths(ok, client.remote, receipt, `refs/heads/${branch}`), [SETTINGS_PATH], `${verb}: more than the settings file changed`);
  }
}));

// Claim R1b. An origin URL that git rewrites with `url.<base>.insteadOf` names another repository than the one checked, so
// every command through the pair refuses it before any fetch or write, while a rewrite to the same repository still works.
// new behaviour
test('ANTI-REGRESSION: every command of an enrolled project refuses a clone whose origin git rewrites to another repository', () => withSaveRemote({ canonical: true }, (fixture) => {
  const { root, ok, repo: home, remote: homeRemote, viaGh } = fixture;
  const client = enrollProject(fixture);
  const receipt = pushReceipt(client);
  const head = settingsCommit(client, [receipt], { settings: settingsText({ planApproval: true, waitForOwner: 'when-needed' }), message: 'held proposal' });
  publish(client, head, 'refs/pull/7/head');
  const other = join(root, 'Standin', 'Other');
  ok(root, ['init', '-q', '--bare', '-b', 'main', other]);
  ok(client.repo, ['push', '-q', other, `${receipt}:refs/heads/main`, `${head}:refs/pull/7/head`]);
  const everyRef = () => [homeRemote, client.remote, other, home, client.repo].map((folder) => refsOf(ok, folder));

  // An honest rewrite of the same repository still works.
  ok(client.repo, ['remote', 'set-url', 'origin', `https://github.com/${CLIENT}`]);
  ok(client.repo, ['config', 'url.git@github.com:.insteadOf', 'https://github.com/']);
  const honest = viaGh('state', { name: CLIENT }, client.pair).result;
  assert.equal(honest.status, 0, `the fixture: an honest rewrite: ${output(honest)}`);
  ok(client.repo, ['config', '--unset', 'url.git@github.com:.insteadOf']);
  ok(client.repo, ['remote', 'set-url', 'origin', `git@github.com:${CLIENT}`]);

  // The checked repository is Standin/Client; git sends every read and write to Standin/Other.
  ok(client.repo, ['config', 'url.git@github.com:Standin/Other.insteadOf', `git@github.com:${CLIENT}`]);
  const untouched = everyRef();
  const replies = { name: 'Standin/Other', number: 8, pulls: { 7: openPull(head) }, listed: [{ number: 7, headRefName: 'settings/0123456789abcdef', isCrossRepository: false }] };
  const problems = [];
  for (const [verb, args, script] of /** @type {[string, string[], string][]} */ ([
    ['state', [], PULL_GH],
    ['main', ['waitForOwner=always'], PULL_GH],
    ['pull', ['waitForOwner=when-needed'], PULL_GH],
    ['undo', [receipt], PULL_GH],
    ['status', ['--pull=7'], STATUS_GH],
    ['status', ['--json'], STATUS_GH],
  ])) {
    const label = `${verb} ${args.join(' ')}`.trim();
    const { result, calls } = viaGh(verb, replies, [...args, ...client.pair], script);
    if (result.status !== 1) problems.push(`${label}: exit ${result.status}, not 1`);
    if (result.stdout !== '') problems.push(`${label}: printed ${JSON.stringify(result.stdout)}`);
    if (!result.stderr.split('\n').some((line) => line.startsWith('settings: ') && line.includes(CLIENT))) problems.push(`${label}: no settings: line naming ${CLIENT}: ${JSON.stringify(result.stderr)}`);
    if (calls.length > 0) problems.push(`${label}: gh was called ${JSON.stringify(calls)}`);
  }
  if (!everyRef().every((refs, at) => refs === untouched[at])) problems.push(`a ref moved: ${JSON.stringify(untouched)} -> ${JSON.stringify(everyRef())}`);
  assert.deepEqual(problems, []);
}));

// Card #105 review repair R5a: an enrolled project's origin is judged in the git environment its commands run in, so git
// configuration only the calling process carries cannot name the right repository while a command's git reaches another.
// new behaviour
test('ANTI-REGRESSION: every command of an enrolled project refuses a clone whose origin only git\'s inherited configuration names rightly', () => withSaveRemote({ canonical: true }, (fixture) => {
  const { root, env, ok, repo: home, remote: homeRemote, viaGh } = fixture;
  const client = enrollProject(fixture);
  const receipt = pushReceipt(client);
  const head = settingsCommit(client, [receipt], { settings: settingsText({ planApproval: true, waitForOwner: 'when-needed' }), message: 'held proposal' });
  publish(client, head, 'refs/pull/7/head');
  const other = join(root, 'Elsewhere', 'Client');
  ok(root, ['init', '-q', '--bare', '-b', 'main', other]);
  ok(client.repo, ['push', '-q', other, `${receipt}:refs/heads/main`, `${head}:refs/pull/7/head`]);
  const everyRef = () => [homeRemote, client.remote, other, home, client.repo].map((folder) => refsOf(ok, folder));

  // Git takes the longest match, so the inherited rewrite wins wherever it is read.
  ok(client.repo, ['config', 'url.git@github.com:Elsewhere/.insteadOf', 'git@github.com:Standin/']);
  const inherited = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.git@github.com:${CLIENT}.insteadOf`, GIT_CONFIG_VALUE_0: `git@github.com:${CLIENT}` };
  const originOf = () => ok(client.repo, ['remote', 'get-url', 'origin']);
  const untouched = everyRef();
  const without = originOf();
  Object.assign(env, inherited);
  assert.deepEqual({ with: originOf(), without }, { with: `git@github.com:${CLIENT}`, without: 'git@github.com:Elsewhere/Client' }, 'the fixture: only the inherited configuration names the listed repository');

  const replies = { name: 'Elsewhere/Client', number: 8, pulls: { 7: openPull(head) }, listed: [{ number: 7, headRefName: 'settings/0123456789abcdef', isCrossRepository: false }] };
  const problems = [];
  for (const [verb, args, script] of /** @type {[string, string[], string][]} */ ([
    ['state', [], PULL_GH],
    ['main', ['waitForOwner=always'], PULL_GH],
    ['pull', ['waitForOwner=when-needed'], PULL_GH],
    ['undo', [receipt], PULL_GH],
    ['status', ['--pull=7'], STATUS_GH],
    ['status', ['--json'], STATUS_GH],
  ])) {
    const label = `${verb} ${args.join(' ')}`.trim();
    const { result, calls } = viaGh(verb, replies, [...args, ...client.pair], script);
    if (result.status !== 1) problems.push(`${label}: exit ${result.status}, not 1`);
    if (result.stdout !== '') problems.push(`${label}: printed ${JSON.stringify(result.stdout)}`);
    if (!result.stderr.split('\n').some((line) => line.startsWith('settings: ') && line.includes(CLIENT))) problems.push(`${label}: no settings: line naming ${CLIENT}: ${JSON.stringify(result.stderr)}`);
    if (calls.length > 0) problems.push(`${label}: gh was called ${JSON.stringify(calls)}`);
  }
  for (const name of Object.keys(inherited)) delete env[name];
  if (!everyRef().every((refs, at) => refs === untouched[at])) problems.push(`a ref moved: ${JSON.stringify(untouched)} -> ${JSON.stringify(everyRef())}`);
  assert.deepEqual(problems, []);
}));

// Claim R1c. The hold is read with the running copy's classifier, so where the project's own main carries another one the
// hold is unknown, for a held change and for one nothing holds alike, and the text form says whose rule decides.
// new behaviour
test('settings status says the hold is unknown where an enrolled project\'s own classifier differs', () => withSaveRemote({ canonical: true }, (fixture) => {
  const { ok, viaGh } = fixture;
  const client = enrollProject(fixture);
  const DIFFERS = 'This project\'s own main decides whether an approval is needed: its settings rule differs from this release\'s.';
  const waiting = [{ key: 'waitForOwner', from: 'on-screen', to: 'when-needed' }];
  const planOn = [{ key: 'planApproval', from: false, to: true }];
  const propose = (number, settings) => {
    const head = settingsCommit(client, [client.main()], { settings: settingsText(settings), message: `proposal ${number}` });
    publish(client, head, `refs/pull/${number}/head`);
    return head;
  };
  const report = (number, state, hold, changes) => ({ number, url: `https://github.com/${CLIENT}/pull/${number}`, state, hold, changes });
  const read = (number, pull, form) => {
    const { result } = viaGh('status', { name: CLIENT, pulls: { [number]: pull }, statuses: {} }, [...form, `--pull=${number}`, ...client.pair], STATUS_GH);
    assert.equal(result.status, 0, `#${number}: ${output(result)}`);
    return result.stdout;
  };
  const jsonOf = (number, pull) => JSON.parse(read(number, pull, ['--json']));
  const textOf = (number, pull) => read(number, pull, []).split('\n');

  // A main whose classifier is byte-identical to this repository's: the hold is read as before.
  const held = propose(31, { waitForOwner: 'when-needed' });
  assert.deepEqual(jsonOf(31, openPull(held)), report(31, 'pending', 'owed', waiting));
  const same = textOf(31, openPull(held));
  assert.ok(same.some((line) => line.startsWith('Pull request #31: pending; hold: owed at ')), same.join('\n'));
  assert.ok(!same.includes(DIFFERS), `an extra line: ${same.join('\n')}`);

  // A main whose classifier file has one added comment line.
  write(join(client.repo, 'scripts/lib/runtimes.mjs'), `${readFileSync(join(client.repo, 'scripts/lib/runtimes.mjs'), 'utf8')}// differs from the release's\n`);
  ok(client.repo, ['add', '-A']);
  ok(client.repo, ['commit', '-q', '-m', 'one more comment line']);
  ok(client.repo, ['push', '-q', 'origin', 'HEAD:main']);
  const heldNow = propose(41, { waitForOwner: 'when-needed' });
  const clear = propose(42, { planApproval: true });
  assert.deepEqual(jsonOf(41, openPull(heldNow)), report(41, 'pending', 'unknown', waiting), 'a held change');
  assert.deepEqual(jsonOf(42, openPull(clear)), report(42, 'pending', 'unknown', planOn), 'a Tier 2 change');
  for (const [number, head] of [[41, heldNow], [42, clear]]) {
    const lines = textOf(number, openPull(head));
    assert.ok(lines.some((line) => line.startsWith(`Pull request #${number}: pending; hold: `)), lines.join('\n'));
    assert.ok(lines.includes(DIFFERS), `#${number}: no line naming whose rule decides: ${lines.join('\n')}`);
  }
  assert.deepEqual(jsonOf(41, { state: 'CLOSED', head: heldNow }), report(41, 'closed', null, waiting), 'a closed pull request');
  const closed = textOf(41, { state: 'CLOSED', head: heldNow });
  assert.ok(!closed.includes(DIFFERS), `a closed pull request: ${closed.join('\n')}`);
}));

// Card #105 review repair R5c: where the project's own classifier differs the hold is unknown whatever was approved, so no
// approval is read and GitHub's failing status read cannot fail the command.
// new behaviour
test('settings status says the hold is unknown without reading an approval where an enrolled project\'s own classifier differs', () => withSaveRemote({ canonical: true }, (fixture) => {
  const { viaGh } = fixture;
  const client = enrollProject(fixture, { classifier: `${readFileSync(join(ROOT, 'scripts/lib/runtimes.mjs'), 'utf8')}// differs from the release's\n` });
  const head = settingsCommit(client, [client.main()], { settings: settingsText({ waitForOwner: 'when-needed' }), message: 'held proposal' });
  publish(client, head, 'refs/pull/51/head');
  const read = (form) => {
    const { result, calls } = viaGh('status', { name: CLIENT, pulls: { 51: openPull(head) }, statuses: { [head]: null } }, [...form, '--pull=51', ...client.pair], STATUS_GH);
    return { result, statusReads: calls.filter(({ args }) => args.some((arg) => /\/commits\/[0-9a-f]+\/status/.test(arg))).length };
  };
  const json = read(['--json']);
  const text = read([]);
  const lines = text.result.stdout.split('\n');
  assert.deepEqual({
    json: { exit: json.result.status, document: json.result.status === 0 ? JSON.parse(json.result.stdout) : output(json.result), statusReads: json.statusReads },
    text: {
      exit: text.result.status,
      hold: lines.includes('Pull request #51: pending; hold: unknown'),
      decides: lines.includes('This project\'s own main decides whether an approval is needed: its settings rule differs from this release\'s.'),
      statusReads: text.statusReads,
    },
  }, {
    json: {
      exit: 0,
      document: { number: 51, url: `https://github.com/${CLIENT}/pull/51`, state: 'pending', hold: 'unknown', changes: [{ key: 'waitForOwner', from: 'on-screen', to: 'when-needed' }] },
      statusReads: 0,
    },
    text: { exit: 0, hold: true, decides: true, statusReads: 0 },
  }, `the text form printed: ${output(text.result)}`);
}));
