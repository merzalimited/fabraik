import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  closeSync, existsSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync,
  realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { MAX_ASSIGNMENT_BYTES } from '../../src/scripts/lib/child-dispatch-screen.mjs';
import { gitEnvironment } from './factory-sync.mjs';

const hook = fileURLToPath(new URL('../../src/.claude/hooks/record-factory-dispatch.mjs', import.meta.url));
const codexHook = fileURLToPath(new URL('../../src/.codex/hooks/record-factory-dispatch.mjs', import.meta.url));
const codexHandoffGuard = fileURLToPath(new URL('../../src/.codex/hooks/check-builder-handoff.mjs', import.meta.url));
const cli = fileURLToPath(new URL('../../src/scripts/child-dispatch-archive.mjs', import.meta.url));
const settingsUrl = new URL('../../src/.claude/settings.json', import.meta.url);
const codexHooksUrl = new URL('../../src/.codex/hooks.json', import.meta.url);
const codexRecorderCommand = 'node "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.codex/hooks/record-factory-dispatch.mjs"';
const pinnedHooks = 'node "${FABRAIK_WORKFLOW_ROOT:-$CLAUDE_PROJECT_DIR}/.claude/hooks/';
const recorderCommand = pinnedHooks + 'record-factory-dispatch.mjs"';
const NO_OWNER_CHECKS = typeof process.getuid !== 'function' && 'the archive refuses a platform without owner and mode checks';
// The Claude recorder reports a gap as the message Claude Code shows the user.
const claudeNotice = (text) => JSON.stringify({ systemMessage: 'Child dispatch archive ' + text + '.' }) + '\n';
const guardCommand = pinnedHooks + 'check-builder-handoff.mjs" || { s=$?; [ -z "$FABRAIK_WORKFLOW_ROOT" ] || exit 2; exit $s; }';

function verifySettings() {
  const { hooks } = JSON.parse(readFileSync(settingsUrl, 'utf8'));
  const commands = (event, tool) => hooks[event]
    .filter((entry) => new RegExp(entry.matcher).test(tool))
    .flatMap((entry) => entry.hooks)
    .filter((entry) => entry.type === 'command')
    .map((entry) => entry.command);
  for (const [event, tool] of [['PreToolUse', 'Agent'], ['PreToolUse', 'SendMessage'], ['PostToolUse', 'Agent']]) {
    assert.ok(commands(event, tool).some((command) => command.startsWith(recorderCommand)),
      event + ' ' + tool + ' invokes the archive recorder');
  }
  assert.ok(commands('PreToolUse', 'Agent').includes(guardCommand), 'the existing handoff guard stays intact');
}

function verifyCodexHooks() {
  const { hooks } = JSON.parse(readFileSync(codexHooksUrl, 'utf8'));
  const commands = (tool) => (hooks.PostToolUse ?? [])
    .filter((entry) => new RegExp(entry.matcher).test(tool))
    .flatMap((entry) => entry.hooks)
    .map((entry) => entry.command);
  for (const tool of ['collaborationspawn_agent', 'collaborationfollowup_task', 'collaborationsend_message']) {
    assert.deepEqual(commands(tool), [codexRecorderCommand], 'PostToolUse ' + tool + ' invokes the archive recorder');
  }
  for (const tool of ['collaborationclose_agent', 'collaborationlist_agents', 'exec', 'Bash']) {
    assert.deepEqual(commands(tool), [], tool + ' never reaches the archive recorder');
  }
}

function readRecords(path) {
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    return database.prepare('SELECT runtime, session, send_id, operation, target, body, body_kind FROM records ORDER BY send_id').all();
  } finally {
    database.close();
  }
}

// A git project and an account home that exist only inside one private scratch directory.
function syntheticProject(t) {
  const fixture = realpathSync.native(mkdtempSync(join(tmpdir(), 'child-dispatch-hook-')));
  // A recorder the handoff guard started may still be leaving the project, and Windows removes no folder a live
  // process works in, so the removal tries again until it has gone.
  t.after(() => rmSync(fixture, { recursive: true, force: true, maxRetries: 10 }));
  const home = join(fixture, 'home');
  const cwd = join(fixture, 'project');
  mkdirSync(home, { mode: 0o700 });
  mkdirSync(cwd, { mode: 0o700 });
  const env = {
    ...Object.fromEntries(Object.entries(gitEnvironment())
      .filter(([name]) => /^(PATH|SystemRoot|WINDIR|ComSpec|PATHEXT)$/i.test(name))),
    HOME: home, USERPROFILE: home, LOCALAPPDATA: home,
    TEMP: fixture, TMP: fixture, TMPDIR: fixture,
    GIT_CONFIG_GLOBAL: join(home, 'absent-git-config'), GIT_CONFIG_NOSYSTEM: '1',
  };
  execFileSync('git', ['init', '-q', '--template='], { cwd, env });
  // userInfo() reads the OS account home even when the child's HOME is set.
  const preload = join(fixture, 'account-home.cjs');
  writeFileSync(preload, `
    const os = require('node:os');
    const userInfo = os.userInfo;
    os.userInfo = (options) => ({ ...userInfo(options), homedir: process.env.HOME });
    require('node:module').syncBuiltinESMExports();
  `, { mode: 0o600 });
  const parentHome = process.env.HOME;
  /** @param {string[]} args */
  const run = (args, input = '') => spawnSync(
    process.execPath, ['--require', preload, ...args], { cwd, env, input, encoding: 'utf8' },
  );
  const homeCheck = run(['--input-type=module', '--eval', `
    import { userInfo } from 'node:os';
    process.stdout.write(userInfo().homedir);
  `]);
  assert.ifError(homeCheck.error);
  assert.equal(homeCheck.status, 0, homeCheck.stderr);
  assert.equal(homeCheck.stdout, home, 'the child resolves the synthetic account home');
  assert.equal(process.env.HOME, parentHome, 'the parent retains its real HOME');
  /** @type {(args: string[], input: string) => Promise<{ status: number | null, stdout: string, stderr: string }>} */
  const start = (args, input) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--require', preload, ...args], { cwd, env });
    const output = { stdout: '', stderr: '' };
    child.stdout.setEncoding('utf8').on('data', (text) => { output.stdout += text; });
    child.stderr.setEncoding('utf8').on('data', (text) => { output.stderr += text; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, ...output }));
    child.stdin.end(input);
  });
  const files = () => readdirSync(fixture, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  return { cwd, home, env, run, start, files };
}

test('the child archive refuses an account whose file ownership it cannot check', (t) => {
  const { cwd, home, run } = syntheticProject(t);
  const noOwner = join(dirname(cwd), 'no-owner.cjs');
  writeFileSync(noOwner, 'process.getuid = undefined;\n', { mode: 0o600 });
  const result = run(['--require', noOwner, cli, 'select']);
  assert.ifError(result.error);
  assert.deepEqual([result.status, result.stdout, result.stderr], [1, '', 'failed\n']);
  const status = run(['--require', noOwner, cli, 'status']);
  assert.ifError(status.error);
  assert.deepEqual([status.status, status.stdout, status.stderr], [4, 'unselected\n', ''], 'no project is selected there');
  assert.deepEqual(readdirSync(home), [], 'the refused selection writes nothing');
});

test('ordinary Claude hooks capture only verified child sends', { skip: NO_OWNER_CHECKS }, (t) => {
  const { cwd, run, files } = syntheticProject(t);

  const ignored = run([hook], JSON.stringify({ cwd, hook_event_name: 'PreToolUse', tool_name: 'Read' }));
  assert.ifError(ignored.error);
  assert.equal(ignored.status, 0, 'the canonical hook entrypoint must run: ' + ignored.stderr);

  const session = '5b58abd8-5c76-43fe-9ba9-62fd30edacff';
  const child = 'ab1380d725c419b1e';
  const launchId = 'toolu_fixture_launch';
  const firstFollowId = 'toolu_fixture_send_one';
  const secondFollowId = 'toolu_fixture_send_two';
  const redactedFollowId = 'toolu_fixture_send_with_credential';
  const launch = 'Begin the café assignment.\r\nRetain this launch line.  ';
  const follow = 'Continue the café assignment.\r\nKeep the kite 🪁 here.  ';
  const unbound = 'This unrelated recipient marker must stay absent.';
  const malformed = 'This malformed envelope marker must stay absent.';
  const canary = 'DispatchHookCredentialFixtureA0DE72';
  const credentialContext = 'Synthetic café follow-up.';
  const credential = `${credentialContext}\r\npassword="${canary}"  `;
  const redacted = 'Synthetic café follow-up.\r\npassword="[REDACTED]"  ';
  const markers = ['Begin the café assignment.', 'Continue the café assignment.', unbound, malformed, canary,
    credentialContext, '[REDACTED]'];

  const expectQuietSuccess = (result, label) => {
    assert.ifError(result.error);
    assert.equal(result.status, 0, label);
    for (const output of [result.stdout, result.stderr]) {
      assert.ok(markers.every((marker) => !output.includes(marker)), label + ' keeps fixture text private');
    }
    return result;
  };
  const callHook = (event) => expectQuietSuccess(run([hook], JSON.stringify({ session_id: session, cwd, ...event })),
    event.hook_event_name + ' ' + event.tool_name);
  const reports = (result, stdout, label) => assert.deepEqual([result.stdout, result.stderr], [stdout, ''], label);
  expectQuietSuccess(run([cli, 'select']), 'select the synthetic project');

  const agent = {
    tool_name: 'Agent',
    tool_use_id: launchId,
    tool_input: { description: 'Synthetic child', subagent_type: 'general-purpose', run_in_background: false, prompt: launch },
  };
  reports(callHook({ hook_event_name: 'PreToolUse', ...agent }), '', 'a stored launch reports nothing');
  reports(callHook({ hook_event_name: 'PostToolUse', ...agent, tool_response: { agentId: child, status: 'completed' } }), '',
    'a linked child reports nothing');
  const send = (toolUseId, to, message) => callHook({
    hook_event_name: 'PreToolUse',
    tool_name: 'SendMessage',
    tool_use_id: toolUseId,
    tool_input: { to, message },
  });
  reports(send(firstFollowId, child, follow), '', 'a stored follow-up reports nothing');
  send(secondFollowId, child, follow);
  reports(send('toolu_fixture_unbound', 'ac24d77314eaa63b2', unbound), claudeNotice('gap (unverified target)'),
    'a message to an unlinked recipient is shown as a gap');
  reports(expectQuietSuccess(run([hook], '{"tool_input":{"message":"' + malformed), 'malformed hook input fails open'),
    claudeNotice('gap (unavailable)'), 'malformed hook input is shown as a gap');

  const databases = files().filter((path) => basename(path) === 'records.sqlite' && statSync(path).size > 0);
  assert.equal(databases.length, 1, 'one nonempty projection belongs to the synthetic project');
  const [databasePath] = databases;
  const assertPrivateFiles = () => assert.ok(files().every((path) => {
    const bytes = readFileSync(path);
    return !bytes.includes(unbound) && !bytes.includes(canary);
  }), 'unbound text and original credential stay out of files');

  const lock = new DatabaseSync(databasePath);
  try {
    lock.exec('BEGIN IMMEDIATE; UPDATE records SET created_at = created_at + 1');
    reports(send(redactedFollowId, child, credential), claudeNotice('projection pending'),
      'a send held in pending storage is shown as pending');
    assert.ok(files().includes(join(dirname(databasePath), 'records.sqlite-journal')), 'fixture has a real rollback journal');
    assertPrivateFiles();
  } finally {
    lock.close();
  }

  const status = expectQuietSuccess(run([cli, 'status']), 'repair through the synthetic project status');
  assert.match(status.stdout, /retained=4 pending=0/u, 'status confirms the queued credential-bearing follow-up repaired');
  const rows = readRecords(databasePath);
  const occurrences = [
    [launchId, 'start', launch, 'exact'], [firstFollowId, 'follow', follow, 'exact'],
    [secondFollowId, 'follow', follow, 'exact'], [redactedFollowId, 'follow', redacted, 'redacted'],
  ];
  assert.equal(rows.length, occurrences.length, 'one launch and three distinct follow-ups are projected');
  for (const [index, [id, operation, body, kind]] of occurrences.entries()) {
    const row = rows[index];
    assert.deepEqual([row.runtime, row.session, row.send_id, row.operation], ['claude', session, id, operation]);
    assert.equal(row.body_kind, kind, 'stored kind for ' + id);
    assert.ok(row.body instanceof Uint8Array && Buffer.from(row.body).equals(Buffer.from(body, 'utf8')),
      'stored body bytes for ' + id);
  }
  assertPrivateFiles();

  expectQuietSuccess(run([cli, 'delete']), 'delete the synthetic archive');
  verifySettings();
});

test('ordinary Codex hooks capture only readable sends to linked children', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { cwd, run, start, files } = syntheticProject(t);
  const session = '019ad3c1-6f0e-7c52-9a41-5d2c8e7b1f03';
  const childThread = '019ad3c1-7a2b-7e10-8c33-0b6d4f9a2e71';
  const child = '/root/quill7';
  const grandchild = '/root/quill7/nib3';
  const launchId = 'exec-0a1c5e7d-3b2f-4c68-9d10-6f4e2a8b7c01';
  const firstFollowId = 'exec-1b2d6f8e-4c30-4d79-8e21-7a5f3b9c8d02';
  const secondFollowId = 'exec-2c3e7a9f-5d41-4e8a-9f32-8b6a4c0d9e03';
  const nestedLaunchId = 'exec-3d4f8b0a-6e52-4f9b-a043-9c7b5d1e0f04';
  const nestedFollowId = 'exec-4e5a9c1b-7f63-4a0c-b154-0d8c6e2f1a05';
  const redactedFollowId = 'exec-5f6b0d2c-8a74-4b1d-8265-1e9d7f3a2b06';
  const overlappingFollowId = 'exec-7b8d2f4e-0c96-4d3f-a487-3a1f9b5c4d07';
  const emptyJournalFollowId = 'exec-8c9e3a5f-1d07-4e4a-b598-4b2a0c6d5e08';
  const goneJournalFollowId = 'exec-9d0f4b6a-2e18-4f5b-8609-5c3b1d7e6f09';
  const newestLaunchId = 'exec-a0e15c7b-3f29-4a6c-9710-6d4c2e8f7a10';
  const newestFollowId = 'exec-b1f26d8c-4a30-4b7d-a821-7e5d3f9a8b11';
  const shortFollowId = 'exec-c2a37e9d-5b41-4c8e-b932-8f6e4a0b9c12';
  const aclJournalFollowId = 'exec-d3b48f0e-6c52-4d9f-8a43-9a7f5b1c0d13';
  const newest = 'Begin the newest café assignment.';
  // Shorter than any encrypted token, so it is ordinary readable text.
  const shortText = 'gAAAAAB';
  const [UNLINKED, UNREADABLE, UNUSABLE] = ['unverified target', 'assignment excluded', 'unavailable'];
  const refusedId = (index) => 'exec-6a7c1e3d-9b85-4c2e-9376-2f0e8a4b3c' + String(index).padStart(2, '0');
  const launch = 'Begin the café assignment.\r\nRetain this launch line.  ';
  const follow = 'Continue the café assignment.\r\nKeep the kite 🪁 here.  ';
  const nestedLaunch = 'Begin the nested café assignment.';
  const nestedFollow = 'Continue the nested café assignment.';
  const canary = 'DispatchHookCredentialFixtureC7B41E';
  const credential = `Synthetic café follow-up.\r\npassword="${canary}"  `;
  const redacted = 'Synthetic café follow-up.\r\npassword="[REDACTED]"  ';
  const refused = (label) => 'This ' + label + ' marker must stay absent.';
  const encrypted = 'gAAAAABrDMJU' + 'EncryptedFixtureStaysAbsent'.repeat(4);
  const credentialName = ['ghp', 'fixturechild0a1b2c3d'].join('_');
  const markers = ['café assignment', 'Synthetic café follow-up.', canary, '[REDACTED]', 'marker must stay absent',
    encrypted, credentialName];

  /** @param {Record<string, unknown>} event */
  const payload = (event) => JSON.stringify({ session_id: session, cwd, hook_event_name: 'PostToolUse', ...event });
  /** @template {{ status: number | null, stdout: string, stderr: string }} Result @param {Result} result */
  const quiet = (result) => {
    assert.equal(result.status, 0, 'the recorder never fails its caller');
    assert.equal(result.stdout, '', 'the recorder never answers Codex');
    assert.ok(markers.every((marker) => !result.stderr.includes(marker)), 'the recorder keeps fixture text private');
    return result;
  };
  /** @param {Record<string, unknown>} event */
  const callHook = (event) => {
    const result = run([codexHook], payload(event));
    assert.ifError(result.error);
    return quiet(result);
  };
  const spawn = (id, name, message, canonical, caller = {}) => callHook({
    tool_name: 'collaborationspawn_agent', tool_use_id: id, tool_input: { task_name: name, message },
    tool_response: canonical, ...caller,
  });
  const send = (tool, id, target, message, extra = {}) => callHook({
    tool_name: 'collaboration' + tool, tool_use_id: id, tool_input: { target, message }, tool_response: '', ...extra,
  });
  const recorded = (result, label) => assert.equal(result.stderr, '', label + ' is recorded without a gap');
  const gap = (result, reason, label) => assert.equal(result.stderr, 'Child dispatch archive gap (' + reason + ').\n',
    label + ' is a reported gap');
  const cliRun = (command) => {
    const result = run([cli, command]);
    assert.ifError(result.error);
    assert.equal(result.status, 0, command + ' the synthetic project');
    return result;
  };

  assert.equal(spawn(refusedId(0), 'early1', refused('unselected project'), '{"task_name":"/root/early1"}').stderr, '',
    'an unselected project stays silent');
  cliRun('select');

  recorded(spawn(launchId, 'quill7', launch, JSON.stringify({ task_name: child })), 'the launch');
  recorded(spawn(launchId, 'quill7', launch, JSON.stringify({ task_name: child })), 'the replayed launch');
  recorded(send('followup_task', firstFollowId, 'quill7', follow), 'the first follow-up');
  recorded(send('followup_task', secondFollowId, 'quill7', follow), 'the identical second follow-up');
  const fromChild = { agent_id: childThread, agent_type: 'default' };
  recorded(spawn(nestedLaunchId, 'nib3', nestedLaunch, JSON.stringify({ task_name: grandchild, nickname: 'Nib' }), fromChild),
    'the launch by a child');
  recorded(send('send_message', nestedFollowId, grandchild, nestedFollow, fromChild), 'the follow-up by a child');

  gap(send('followup_task', refusedId(1), 'early1', refused('unlinked child')), UNLINKED, 'a child launched before selection');
  gap(send('followup_task', refusedId(2), 'nib3', refused('other sender name')), UNLINKED, "another sender's child by name");
  gap(send('send_message', refusedId(3), grandchild, refused('other sender path')), UNLINKED, "another sender's child by path");
  gap(send('send_message', refusedId(4), 'quill7/nib3', refused('nested reference'), fromChild), UNLINKED, 'a nested relative reference');
  gap(send('send_message', refusedId(5), '/root', refused('parent'), fromChild), UNLINKED, 'a message to the parent');
  gap(send('followup_task', 'call_0f1e2d3c4b5a69788796a5b4c3d2e1f0', 'quill7', refused('direct call')), UNREADABLE,
    'a direct call');
  gap(send('followup_task', refusedId(6), 'quill7', refused('refused send'), { tool_response: 'agent is closed' }), UNUSABLE,
    'a send Codex did not accept');
  gap(spawn(refusedId(7), 'ghost1', refused('unconfirmed launch'), 'spawn failed'), UNUSABLE, 'a launch without its child');
  gap(send('followup_task', refusedId(8), 'ghost1', refused('unconfirmed child')), UNLINKED, 'a child Codex never confirmed');
  gap(spawn(refusedId(9), 'ghost2', refused('misnamed launch'), JSON.stringify({ task_name: '/root/other9' })),
    UNUSABLE, 'a launch that returns another child');
  gap(spawn(refusedId(11), 'quill8', refused('unrooted launch'), JSON.stringify({ task_name: 'unexpected/quill8' })),
    UNUSABLE, 'a launch that returns no canonical path');
  gap(spawn(refusedId(12), credentialName, refused('credential name'), JSON.stringify({ task_name: '/root/' + credentialName })),
    UNUSABLE, 'a child named like a credential');
  gap(send('followup_task', refusedId(13), credentialName, refused('credential name follow-up')), UNLINKED,
    'a follow-up to a child named like a credential');
  gap(send('followup_task', refusedId(14), 'quill7', encrypted), UNREADABLE, 'an encrypted message under a Code Mode identifier');
  recorded(send('followup_task', shortFollowId, 'quill7', shortText), 'a short readable message that only begins like a token');
  assert.equal(send('followup_task', refusedId(10), 'quill7', refused('early event'), { hook_event_name: 'PreToolUse' }).stderr,
    '', 'an event before the send is ignored');

  const databases = files().filter((path) => basename(path) === 'records.sqlite' && statSync(path).size > 0);
  assert.equal(databases.length, 1, 'one nonempty projection belongs to the synthetic project');
  const [databasePath] = databases;
  const assertPrivateFiles = () => assert.ok(files().every((path) => {
    const bytes = readFileSync(path);
    return ['marker must stay absent', canary, encrypted, credentialName].every((text) => !bytes.includes(text));
  }), 'refused text and the original credential stay out of files');

  const lock = new DatabaseSync(databasePath);
  try {
    lock.exec('BEGIN IMMEDIATE; UPDATE records SET created_at = created_at + 1');
    assert.equal(send('send_message', redactedFollowId, child, credential).stderr, 'Child dispatch archive projection pending.\n',
      'a locked projection leaves the follow-up queued');
    assert.ok(files().includes(join(dirname(databasePath), 'records.sqlite-journal')), 'fixture has a real rollback journal');
    assertPrivateFiles();
  } finally {
    lock.close();
  }

  // A send that arrives while another holds the project selection waits its turn instead of becoming a gap.
  const selection = new DatabaseSync(join(dirname(dirname(databasePath)), 'selection.sqlite'));
  const reached = join(dirname(cwd), 'selection-reached');
  const announcing = join(dirname(cwd), 'announce-selection.cjs');
  writeFileSync(announcing, `
    const { DatabaseSync } = require('node:sqlite');
    const { exec } = DatabaseSync.prototype;
    DatabaseSync.prototype.exec = function (sql) {
      if (sql === 'BEGIN IMMEDIATE' && this.location().endsWith('selection.sqlite')) {
        require('node:fs').writeFileSync(${JSON.stringify(reached)}, '');
      }
      return exec.call(this, sql);
    };
  `, { mode: 0o600 });
  let overlapping;
  try {
    selection.exec('BEGIN IMMEDIATE');
    let returned = false;
    overlapping = start(['--require', announcing, codexHook], payload({
      tool_name: 'collaborationfollowup_task', tool_use_id: overlappingFollowId, tool_input: { target: 'quill7', message: follow },
      tool_response: '',
    })).finally(() => { returned = true; });
    // Release the selection only once the recorder has asked for it, so the send really met the lock.
    while (!returned && !files().includes(reached)) await delay(10);
    assert.ok(files().includes(reached), 'the overlapping send asked for the held selection');
  } finally {
    selection.close();
  }
  recorded(quiet(await overlapping), 'the overlapping follow-up');

  // That other send's rollback journal is empty for an instant and gone the next.
  const journal = join(dirname(dirname(databasePath)), 'selection.sqlite-journal');
  writeFileSync(journal, '', { mode: 0o600 });
  recorded(send('followup_task', emptyJournalFollowId, 'quill7', follow), 'a follow-up beside an empty journal');
  const header = Buffer.alloc(512);
  header.writeUInt32BE(512, 20);
  header.writeUInt32BE(4096, 24);
  writeFileSync(journal, header);
  const vanishing = join(dirname(cwd), 'vanishing-journal.cjs');
  writeFileSync(vanishing, `
    const fs = require('node:fs');
    const { openSync } = fs;
    fs.openSync = (path, ...rest) => {
      if (String(path).endsWith('selection.sqlite-journal')) fs.rmSync(path);
      return openSync(path, ...rest);
    };
    require('node:module').syncBuiltinESMExports();
  `, { mode: 0o600 });
  const beside = run(['--require', vanishing, codexHook], payload({
    tool_name: 'collaborationfollowup_task', tool_use_id: goneJournalFollowId, tool_input: { target: 'quill7', message: follow },
    tool_response: '',
  }));
  assert.ifError(beside.error);
  recorded(quiet(beside), 'a follow-up whose neighbour commits mid-check');
  // macOS lists each file's access control before opening it, and the journal can disappear during that listing.
  writeFileSync(journal, header, { mode: 0o600 });
  const listing = join(dirname(cwd), 'listing-journal.cjs');
  writeFileSync(listing, `
    const fs = require('node:fs');
    const childProcess = require('node:child_process');
    const { execFileSync } = childProcess;
    Object.defineProperty(process, 'platform', { value: 'darwin' });
    childProcess.execFileSync = (file, args, options) => {
      if (file !== '/bin/ls') return execFileSync(file, args, options);
      const path = args.at(-1);
      if (path.endsWith('selection.sqlite-journal')) {
        fs.rmSync(path);
        throw new Error('ls: no such file');
      }
      return (fs.lstatSync(path).isDirectory() ? 'd' : '-') + 'rwx------  1 fixture fixture 0 Jan  1 00:00 fixture\\n';
    };
    require('node:module').syncBuiltinESMExports();
  `, { mode: 0o600 });
  const listed = run(['--require', listing, codexHook], payload({
    tool_name: 'collaborationfollowup_task', tool_use_id: aclJournalFollowId, tool_input: { target: 'quill7', message: follow },
    tool_response: '',
  }));
  assert.ifError(listed.error);
  recorded(quiet(listed), 'a follow-up whose neighbour commits during the access-control listing');

  // A full link table gives up its oldest child for the newest launch.
  const links = new DatabaseSync(join(dirname(dirname(databasePath)), 'selection.sqlite'));
  try {
    const link = links.prepare('INSERT INTO child_link VALUES (?, ?, ?, ?)');
    const [{ held }] = links.prepare('SELECT count(*) AS held FROM child_link').all();
    links.exec('BEGIN');
    link.run('codex', session, '/root/oldest0', Date.now() - 60_000);
    for (let index = Number(held) + 1; index < 1024; index++) link.run('codex', session, '/root/filler' + index, Date.now());
    links.exec('COMMIT');
  } finally {
    links.close();
  }
  recorded(spawn(newestLaunchId, 'newest1', newest, JSON.stringify({ task_name: '/root/newest1' })), 'a launch into a full table');
  recorded(send('followup_task', newestFollowId, 'newest1', follow), 'a follow-up to the newest child');
  gap(send('followup_task', refusedId(15), 'oldest0', refused('evicted child')), UNLINKED, 'a follow-up to the evicted oldest child');
  const kept = new DatabaseSync(join(dirname(dirname(databasePath)), 'selection.sqlite'), { readOnly: true });
  try {
    assert.equal(kept.prepare('SELECT count(*) AS held FROM child_link').get()?.held, 1024, 'eviction gives up one link only');
  } finally {
    kept.close();
  }

  // A link is kept however old it is, so a child launched long ago is still reached.
  const aged = new DatabaseSync(join(dirname(dirname(databasePath)), 'selection.sqlite'));
  try {
    const result = aged.prepare('UPDATE child_link SET linked_at = ? WHERE child = ?')
      .run(Date.now() - 400 * 24 * 60 * 60 * 1000, '/root/newest1');
    assert.equal(result.changes, 1, 'the fixture ages one link');
  } finally {
    aged.close();
  }
  recorded(send('followup_task', newestFollowId, 'newest1', follow), 'a follow-up through a link made long ago');

  assert.match(cliRun('status').stdout, /retained=13 pending=0/u, 'status repairs the queued follow-up');
  assert.match(cliRun('status').stdout, /retained=13 pending=0/u, 'a second repair adds nothing');
  const rows = new Map(readRecords(databasePath).map((row) => [row.send_id, row]));
  const sender = session + ':' + childThread;
  /** @type {[string, string, string, string | null, string, string][]} */
  const occurrences = [
    [launchId, session, 'start', null, launch, 'exact'],
    [firstFollowId, session, 'follow', child, follow, 'exact'],
    [secondFollowId, session, 'follow', child, follow, 'exact'],
    [nestedLaunchId, sender, 'start', null, nestedLaunch, 'exact'],
    [nestedFollowId, sender, 'follow', grandchild, nestedFollow, 'exact'],
    [redactedFollowId, session, 'follow', child, redacted, 'redacted'],
    [overlappingFollowId, session, 'follow', child, follow, 'exact'],
    [emptyJournalFollowId, session, 'follow', child, follow, 'exact'],
    [goneJournalFollowId, session, 'follow', child, follow, 'exact'],
    [aclJournalFollowId, session, 'follow', child, follow, 'exact'],
    [shortFollowId, session, 'follow', child, shortText, 'exact'],
    [newestLaunchId, session, 'start', null, newest, 'exact'],
    [newestFollowId, session, 'follow', '/root/newest1', follow, 'exact'],
  ];
  assert.equal(rows.size, occurrences.length, 'only the accepted sends are projected');
  for (const [id, from, operation, target, body, kind] of occurrences) {
    const row = rows.get(id);
    assert.ok(row, 'a stored occurrence for ' + id);
    assert.deepEqual([row.runtime, row.session, row.operation, row.target, row.body_kind],
      ['codex', from, operation, target, kind], 'stored occurrence for ' + id);
    assert.ok(row.body instanceof Uint8Array && Buffer.from(row.body).equals(Buffer.from(body, 'utf8')),
      'stored body bytes for ' + id);
  }
  assertPrivateFiles();

  cliRun('delete');
  verifyCodexHooks();
});

// The Codex handoff guard as its entry point runs it. The watch preload reaches the recorder process the guard starts
// for a bound handoff through the environment. While the hold file stands it holds that process before it reads
// anything and reports whether it leads its own process group; it always reports whether handoff text reached the
// recorder's arguments or environment and, when the recorder ends, its exit code. It holds the archive's first step in
// any other process, so a guard that stored the handoff itself would be held.
function handoffGuard(t) {
  const project = syntheticProject(t);
  const { cwd, run, files } = project;
  const session = '01a224d7-1cd3-7963-b811-13b6f9a3b3c4';
  const builder = (index) => '01a22519-d3f2-7bd0-95ef-5f6a6b6ead0' + index;
  const bound = 'Your builder handoff, checked against .agents/templates/builder-handoff.md and bound to this builder thread:\n\n';
  const watch = join(dirname(cwd), 'recorders');
  const preload = join(dirname(cwd), 'recorder-watch.cjs');
  // Every synthetic handoff starts with the first; the second is the credential some of them carry.
  const needles = ['Build ', 'BoundHandoffCredentialFixture9D2A7C'];
  // The recorder is a new Node process, which loads this watch and the synthetic account home from the environment.
  const startup = [join(dirname(cwd), 'account-home.cjs'), preload].map((path) => '--require ' + JSON.stringify(path)).join(' ');
  mkdirSync(watch, { mode: 0o700 });
  writeFileSync(preload, `
    process.env.NODE_OPTIONS = ${JSON.stringify(startup)};
    const { execFileSync } = require('node:child_process');
    const { existsSync, renameSync, writeFileSync } = require('node:fs');
    const { join } = require('node:path');
    const os = require('node:os');
    const watch = ${JSON.stringify(watch)};
    const hold = () => {
      if (!existsSync(join(watch, 'hold'))) return;
      const group = execFileSync('ps', ['-o', 'pgid=', '-p', String(process.pid)], { encoding: 'utf8' });
      writeFileSync(join(watch, 'held'), JSON.stringify(Number(group) === process.pid));
      while (existsSync(join(watch, 'hold'))) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    };
    if (process.argv[2] === 'record-bound-handoff') {
      const surfaces = [...process.execArgv, ...process.argv, ...Object.keys(process.env), ...Object.values(process.env)];
      const exposed = surfaces.some((value) => ${JSON.stringify(needles)}.some((needle) => value.includes(needle)));
      process.on('exit', (code) => {
        const ending = join(watch, 'ending-' + process.pid);
        writeFileSync(ending, JSON.stringify({ exposed, code }));
        renameSync(ending, join(watch, 'ended-' + process.pid));
      });
      hold();
    } else {
      const userInfo = os.userInfo;
      os.userInfo = (options) => {
        hold();
        return userInfo(options);
      };
      require('node:module').syncBuiltinESMExports();
    }
  `, { mode: 0o600 });
  const recorders = () => readdirSync(watch).filter((name) => name.startsWith('ended-'));
  const ended = () => recorders().length;
  const endings = () => recorders().map((name) => JSON.parse(readFileSync(join(watch, name), 'utf8')));
  const exposed = () => endings().some((ending) => ending.exposed);
  const exitCodes = () => endings().map((ending) => ending.code);
  /** @param {number} count */
  const settled = async (count) => {
    for (let waited = 0; ended() < count; waited += 10) {
      assert.ok(waited < 10_000, 'recorder ' + count + ' ends');
      await delay(10);
    }
  };
  /** @param {string} root @param {string} name */
  const record = (root, name) => join(root, '.claude', 'worklog', 'handoffs', session, name + '.md');
  /** @param {string} root @param {string} text */
  const pending = (root, text) => {
    mkdirSync(dirname(record(root, 'pending')), { recursive: true });
    writeFileSync(record(root, 'pending'), text);
  };
  // Holds every recorder at its start until the returned function releases them.
  const holdRecorders = () => {
    writeFileSync(join(watch, 'hold'), '', { mode: 0o600 });
    return () => rmSync(join(watch, 'hold'), { force: true });
  };
  const held = async () => {
    for (let waited = 0; !existsSync(join(watch, 'held')); waited += 10) {
      assert.ok(waited < 10_000, 'the recorder is started');
      await delay(10);
    }
    return JSON.parse(readFileSync(join(watch, 'held'), 'utf8'));
  };
  const event = (index) => JSON.stringify({
    session_id: session, cwd, hook_event_name: 'SubagentStart', agent_type: 'builder', agent_id: builder(index),
  });
  /** @param {string[]} [flags] */
  const guard = (flags = []) => ['--require', preload, ...flags, codexHandoffGuard];
  // The guard's own answer to a starting builder is the bound handoff, whatever becomes of its recording.
  /** @param {{ status: number | null, stdout: string, stderr: string }} result @param {string} text */
  const answers = (result, text) => assert.deepEqual([result.status, result.stdout, result.stderr], [0, bound + text, ''],
    'the builder is handed its original handoff and nothing else');
  /** @param {number} index @param {string} text @param {string[]} [flags] */
  const bind = async (index, text, flags) => {
    const before = ended();
    pending(cwd, text);
    const result = run(guard(flags), event(index));
    assert.ifError(result.error);
    answers(result, text);
    await settled(before + 1);
  };
  // Adds a worktree of the synthetic project at a path.
  /** @param {string} path */
  const worktree = (path) => {
    /** @param {string[]} args */
    const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args], { cwd, env: project.env });
    git('commit', '-q', '--allow-empty', '-m', 'Fixture');
    git('worktree', 'add', '-q', '--detach', path);
  };
  // The guard's result while recorders are held. It must finish without them, so a guard that waits for its recorder
  // fails here instead of holding the test.
  /** @param {number} index @param {string[]} [flags] */
  const answerWhileHeld = async (index, flags) => {
    // Closing is what Codex waits for: the guard's exit and the end of its output.
    const answer = await Promise.race([project.start(guard(flags), event(index)), delay(5_000, null, { ref: false })]);
    assert.ok(answer, 'the guard finishes while its recorder has read nothing');
    return answer;
  };
  const select = () => {
    const selected = run([cli, 'select']);
    assert.ifError(selected.error);
    assert.equal(selected.status, 0, 'select the synthetic project');
  };
  const stored = () => files()
    .filter((path) => basename(path) === 'records.sqlite' && statSync(path).size > 0).flatMap(readRecords);
  /** @param {string} name @param {string} source */
  const flag = (name, source) => {
    const path = join(dirname(cwd), name);
    writeFileSync(path, source, { mode: 0o600 });
    return ['--require', path];
  };
  // The recorder takes no Node option from its guard, so a flag it must load as well travels as the watch does.
  /** @param {string} name @param {string} source */
  const recorderFlag = (name, source) => flag(name, source
    + "process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, '--require ' + JSON.stringify(__filename)].filter(Boolean).join(' ');\n");
  return {
    ...project, session, builder, record, pending, event, guard, answers, answerWhileHeld, bind, settled, ended, exposed,
    exitCodes, holdRecorders, held, worktree, select, stored, flag, recorderFlag,
  };
}

test('the Codex handoff guard keeps its answer and stores nothing for a project the archive has not selected', async (t) => {
  const { home, bind, exitCodes, recorderFlag } = handoffGuard(t);
  const handoff = 'Build the café slice.\r\nKeep the kite 🪁 here.  ';
  await bind(0, handoff);
  await bind(5, handoff, recorderFlag('no-owner.cjs', 'process.getuid = undefined;\n'));
  assert.deepEqual(exitCodes(), [0, 0], 'each recorder ran to its end');
  assert.deepEqual(readdirSync(home), [], 'an unselected project keeps no handoff, with or without ownership checks');
});

test('the Codex handoff guard records the handoff it binds to a builder', { skip: NO_OWNER_CHECKS }, async (t) => {
  const {
    cwd, home, run, files, session, builder, pending, event, guard, answers, bind, exposed, select, stored, flag,
  } = handoffGuard(t);
  const unbound = 'No builder handoff is bound to this builder thread, so every tool call will be refused: stop and report that the coordinator must dispatch it through .agents/templates/builder-handoff.md.\n';
  const handoff = 'Build the café slice.\r\nKeep the kite 🪁 here.  ';
  const canary = 'BoundHandoffCredentialFixture9D2A7C';
  const credential = `Build the next café slice.\r\npassword="${canary}"  `;
  const uncertain = `Build the last slice.\nhttps://example.invalid/path?token=${canary}(beta&room=blue\n`;

  select();

  await bind(1, handoff);
  await bind(2, credential);
  // A credential with no certain extent leaves the whole handoff out.
  await bind(6, uncertain);
  const stray = join(dirname(dirname(files().filter((path) => basename(path) === 'records.sqlite')[0])), 'stray');
  writeFileSync(stray, '', { mode: 0o600 });
  // An archive that cannot be trusted keeps nothing.
  await bind(3, handoff);
  rmSync(stray);
  // The archive keeps a handoff of its limit in bytes and none longer. The guard goes by a text's length in UTF-16 code
  // units, which its bytes never number fewer than: for a text longer than that limit it starts no recorder and computes
  // no digest. The guard holds the limit as a number of its own and loads no archive module. This watch notes each
  // recorder the guard starts, the length of each handoff it digests and each archive module it loads.
  const limit = 'Build ' + 'x'.repeat(MAX_ASSIGNMENT_BYTES - 6);
  const wide = 'Build ' + 'é'.repeat(MAX_ASSIGNMENT_BYTES / 2);
  const starts = join(dirname(cwd), 'recorder-starts');
  const digests = join(dirname(cwd), 'guard-digests');
  const loads = join(dirname(cwd), 'guard-loads');
  const watchGuard = flag('watch-guard.cjs', `
    const child = require('node:child_process');
    const crypto = require('node:crypto');
    const { appendFileSync } = require('node:fs');
    const { spawn } = child;
    const { createHash } = crypto;
    child.spawn = (...args) => {
      appendFileSync(${JSON.stringify(starts)}, '1');
      return spawn(...args);
    };
    crypto.createHash = (...args) => {
      const hash = createHash(...args);
      const { update } = hash;
      hash.update = (data, ...rest) => {
        if (typeof data === 'string' && data.startsWith('Build ')) appendFileSync(${JSON.stringify(digests)}, data.length + ' ');
        update.call(hash, data, ...rest);
        return hash;
      };
      return hash;
    };
    require('node:module').registerHooks({
      resolve(specifier, context, next) {
        if (/child-dispatch-[^/]*$/.test(specifier)) appendFileSync(${JSON.stringify(loads)}, specifier.split('/').pop() + ' ');
        return next(specifier, context);
      },
    });
    require('node:module').syncBuiltinESMExports();
  `);
  const work = () => [starts, digests, loads].map((path) => existsSync(path) ? readFileSync(path, 'utf8') : '');
  await bind(7, limit, watchGuard);
  assert.deepEqual(work(), ['1', limit.length + ' ', ''],
    'the guard digests a handoff the archive can keep and starts a recorder for it, loading no archive module');
  pending(cwd, limit + 'x');
  const long = run(guard(watchGuard), event(8));
  assert.ifError(long.error);
  answers(long, limit + 'x');
  assert.deepEqual(work(), ['1', limit.length + ' ', ''],
    'a handoff too long for the archive to keep is not digested and starts no recorder');
  // The guard goes by the length of the text, never a count of its bytes: a shorter text of more bytes than the archive
  // keeps still starts a recorder, which stores nothing.
  await bind(9, wide, watchGuard);
  assert.deepEqual(work(), ['11', limit.length + ' ' + wide.length + ' ', ''], 'the guard measures a handoff by its length alone');
  const loose = run(guard(watchGuard), event(4));
  assert.ifError(loose.error);
  assert.deepEqual([loose.status, loose.stdout, loose.stderr], [0, unbound, ''], 'a builder with no handoff is told so');
  assert.deepEqual(work(), ['11', limit.length + ' ' + wide.length + ' ', ''], 'a builder with no handoff starts no recorder');

  const rows = stored();
  /** @type {[number, string, string][]} */
  const expected = [
    [1, handoff, 'exact'], [2, 'Build the next café slice.\r\npassword="[REDACTED]"  ', 'redacted'], [7, limit, 'exact'],
  ];
  assert.equal(rows.length, expected.length, 'one record for each handoff the archive could keep');
  for (const [position, [index, body, kind]] of expected.entries()) {
    const row = rows[position];
    assert.deepEqual([row.runtime, row.session, row.send_id, row.operation, row.target, row.body_kind],
      ['codex', session, 'handoff-' + builder(index), 'start', null, kind], 'the record names the root session and the builder');
    assert.ok(row.body instanceof Uint8Array && Buffer.from(row.body).equals(Buffer.from(body, 'utf8')),
      'the stored handoff is exact outside a redacted credential');
  }
  assert.ok(files().filter((path) => path.startsWith(home)).every((path) => !readFileSync(path).includes(canary)),
    'the original credential stays out of the archive');
  assert.equal(exposed(), false, 'no handoff text reaches a recorder’s arguments or environment');
});

test('the Codex handoff guard answers while its recorder is held', { skip: NO_OWNER_CHECKS }, async (t) => {
  const {
    cwd, session, builder, pending, answers, answerWhileHeld, settled, ended, holdRecorders, held, select, stored,
  } = handoffGuard(t);
  select();
  // Small enough for the archive to keep, and larger than a pipe holds once written as JSON: a guard that sent it to
  // its recorder through a pipe would wait for the recorder to read it.
  const long = 'Build the long slice.\n' + '\u0001'.repeat(60_000);
  pending(cwd, long);
  const release = holdRecorders();
  try {
    answers(await answerWhileHeld(1), long);
    assert.equal(await held(), true, 'the recorder runs in a process group of its own');
    assert.equal(ended(), 0, 'the recorder is still held');
    assert.deepEqual(stored(), [], 'nothing is stored while the recorder is held');
  } finally {
    release();
  }
  await settled(1);
  const rows = stored();
  assert.deepEqual(rows.map((row) => [row.session, row.send_id, row.body_kind]), [[session, 'handoff-' + builder(1), 'exact']],
    'the released recorder stores the handoff');
  assert.ok(rows[0].body instanceof Uint8Array && Buffer.from(rows[0].body).equals(Buffer.from(long, 'utf8')), 'the stored handoff is exact');
});

test('the Codex handoff guard records a handoff held in another worktree of its project', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { cwd, run, session, builder, pending, event, guard, answers, settled, worktree, select, stored } = handoffGuard(t);
  select();
  // The session runs in the main checkout while a job's worktree holds the handoff.
  const job = join(dirname(cwd), 'job');
  worktree(job);
  const text = 'Build the job’s slice.';
  pending(job, text);
  // Each checkout has a startup module of one name, and the session's Node loads its own by a relative path.
  const started = join(dirname(cwd), 'worktree-startup');
  writeFileSync(join(cwd, 'startup.cjs'), '');
  writeFileSync(join(job, 'startup.cjs'), `require('node:fs').writeFileSync(${JSON.stringify(started)}, '');\n`);
  const result = run(guard(['--require', './startup.cjs']), event(1));
  assert.ifError(result.error);
  answers(result, text);
  await settled(1);
  assert.equal(existsSync(started), false, 'the recorder loads no startup code from the worktree');
  const rows = stored();
  assert.deepEqual(rows.map((row) => [row.session, row.send_id, row.body_kind]), [[session, 'handoff-' + builder(1), 'exact']],
    'the handoff is stored from the worktree that holds it');
  assert.ok(rows[0].body instanceof Uint8Array && Buffer.from(rows[0].body).equals(Buffer.from(text, 'utf8')), 'the stored handoff is exact');
});

test('the Codex handoff guard records only the text it handed over', { skip: NO_OWNER_CHECKS }, async (t) => {
  const text = 'Build the café slice.';
  /** @type {[string, (bound: string, aside: string) => void][]} */
  const changes = [
    ['a handoff file changed after the builder was handed it is not stored', (bound) => writeFileSync(bound, 'Build a different slice.')],
    ['a link put in the handoff file’s place is not followed', (bound, aside) => {
      writeFileSync(aside, text);
      rmSync(bound);
      symlinkSync(aside, bound);
    }],
    ['a link put in the place of the folder that holds the handoff file is not followed', (bound, aside) => {
      renameSync(dirname(bound), aside);
      symlinkSync(aside, dirname(bound));
    }],
  ];
  for (const [outcome, change] of changes) {
    const { cwd, builder, record, pending, answers, answerWhileHeld, settled, holdRecorders, held, select, stored } = handoffGuard(t);
    select();
    pending(cwd, text);
    const release = holdRecorders();
    try {
      answers(await answerWhileHeld(1), text);
      await held();
      change(record(cwd, builder(1)), join(dirname(cwd), 'aside'));
    } finally {
      release();
    }
    await settled(1);
    assert.deepEqual(stored(), [], outcome);
  }
});

test('the Codex handoff guard keeps its answer when its recorder cannot run', (t) => {
  const { cwd, run, pending, event, guard, answers, flag } = handoffGuard(t);
  /** @type {[string, string, string][]} */
  const cases = [
    ['absent-node.cjs', `process.execPath = ${JSON.stringify(join(dirname(cwd), 'absent-node'))};\n`, 'Build one slice.'],
    ['unusable-node.cjs', "process.execPath = 'unusable\\0node';\n", 'Build another slice.'],
  ];
  for (const [index, [name, source, text]] of cases.entries()) {
    pending(cwd, text);
    const result = run(guard(flag(name, source)), event(index));
    assert.ifError(result.error);
    answers(result, text);
  }
});

// Another project's handoff is bound from this session when Git settings it inherits name that project's repository.
function otherProject({ cwd, env, pending, flag }, text) {
  const other = join(dirname(cwd), 'other-project');
  mkdirSync(other, { mode: 0o700 });
  execFileSync('git', ['init', '-q', '--template='], { cwd: other, env });
  pending(other, text);
  return { other, elsewhere: flag('other-repository.cjs', `process.env.GIT_DIR = ${JSON.stringify(join(other, '.git'))};\n`) };
}

test('the Codex handoff guard records a handoff only under the project that holds it', { skip: NO_OWNER_CHECKS }, async (t) => {
  const fixture = handoffGuard(t);
  const { run, event, guard, answers, settled, select, stored } = fixture;
  select();
  const text = 'Build the other project’s slice.';
  const { elsewhere } = otherProject(fixture, text);
  const result = run(guard(elsewhere), event(1));
  assert.ifError(result.error);
  answers(result, text);
  await settled(1);
  assert.deepEqual(stored(), [], 'the selected project keeps no handoff of another project');
});

test('the Codex handoff guard records no handoff under a project that takes its folder', { skip: NO_OWNER_CHECKS }, async (t) => {
  const fixture = handoffGuard(t);
  const { builder, record, answers, answerWhileHeld, settled, holdRecorders, held, worktree, select, stored } = fixture;
  select();
  const text = 'Build the other project’s slice.';
  const { other, elsewhere } = otherProject(fixture, text);
  const release = holdRecorders();
  try {
    answers(await answerWhileHeld(1, elsewhere), text);
    await held();
    // The other project's folder goes, and a worktree of the selected project takes its path, handoff file and all.
    rmSync(other, { recursive: true });
    worktree(other);
    mkdirSync(dirname(record(other, builder(1))), { recursive: true });
    writeFileSync(record(other, builder(1)), text);
  } finally {
    release();
  }
  await settled(1);
  assert.deepEqual(stored(), [], 'the selected project keeps no handoff bound in another project’s folder');
});

test('an existing child archive stays closed where file ownership cannot be checked', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { cwd, home, run, files, session, bind, select, recorderFlag } = handoffGuard(t);
  select();
  const archive = () => files().filter((path) => path.startsWith(home)).map((path) => [path, readFileSync(path).toString('hex')]);
  const before = archive();
  const noOwner = recorderFlag('no-owner.cjs', 'process.getuid = undefined;\n');
  for (const command of ['status', 'delete']) {
    const result = run([...noOwner, cli, command]);
    assert.ifError(result.error);
    assert.deepEqual([result.status, result.stdout, result.stderr], [1, '', 'failed\n'], command + ' refuses the archive');
  }
  const gap = 'Child dispatch archive gap (unavailable).\n';
  const claude = run([...noOwner, hook], JSON.stringify({
    session_id: session, cwd, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_fixture_launch',
    tool_input: { description: 'Synthetic child', subagent_type: 'general-purpose', run_in_background: false, prompt: 'Begin.' },
  }));
  assert.ifError(claude.error);
  assert.deepEqual([claude.status, claude.stdout, claude.stderr], [0, claudeNotice('gap (unavailable)'), ''],
    'the Claude recorder reports the gap');
  const codex = run([...noOwner, codexHook], JSON.stringify({
    session_id: session, cwd, hook_event_name: 'PostToolUse', tool_name: 'collaborationspawn_agent',
    tool_use_id: 'exec-0a1c5e7d-3b2f-4c68-9d10-6f4e2a8b7c01', tool_input: { task_name: 'quill7', message: 'Begin.' },
    tool_response: JSON.stringify({ task_name: '/root/quill7' }),
  }));
  assert.ifError(codex.error);
  assert.deepEqual([codex.status, codex.stdout, codex.stderr], [0, '', gap], 'the Codex recorder reports the gap');
  await bind(1, 'Build the café slice.', noOwner);
  assert.deepEqual(archive(), before, 'the archive is left as it was');
});

test('a full child archive names its cause', { skip: NO_OWNER_CHECKS }, async (t) => {
  const { cwd, home, run } = syntheticProject(t);
  const { captureChildDispatch, captureNotice } = await import('../../src/scripts/lib/child-dispatch-archive.mjs');
  const options = { stateRoot: join(home, '.fabraik-child-dispatch') };
  assert.equal(run([cli, 'select']).stdout, 'selected\n', 'the synthetic project is selected');
  const body = 'Keep the synthetic kite aloft. '.repeat(Math.floor(MAX_ASSIGNMENT_BYTES / 31));
  const capture = (index) => captureChildDispatch(cwd, {
    runtime: 'claude', session: 'fixture-parent', sendId: 'fixture-' + index, operation: 'start', target: null, body,
  }, options);
  const states = [capture(0).state];
  // The reporting database is never trimmed. The fixture sizes it at its one gibibyte limit with pages no row uses,
  // which occupy no disk.
  const limit = 1024 * 1024 * 1024;
  const file = openSync(join(options.stateRoot, readdirSync(options.stateRoot)[0], 'archive', 'records.sqlite'), 'r+');
  try {
    const header = Buffer.alloc(32);
    assert.equal(readSync(file, header, 0, header.length, 0), header.length);
    header.writeUInt32BE(limit / header.readUInt16BE(16), 28);
    writeSync(file, header, 28, 4, 28);
    ftruncateSync(file, limit);
  } finally {
    closeSync(file);
  }
  for (let index = 1; index < 400 && states.at(-1) !== 'skipped'; index++) {
    const result = capture(index);
    if (result.state === states.at(-1)) continue;
    states.push(result.state);
    if (result.state === 'recorded') continue;
    assert.deepEqual([result.reason, captureNotice(result)], ['storage-full', 'Child dispatch archive gap (storage full).'],
      'a ' + result.state + ' send names the full archive');
  }
  assert.deepEqual(states, ['recorded', 'pending', 'skipped'], 'the reporting database fills, then pending storage');
  const status = run([cli, 'status']);
  assert.ifError(status.error);
  assert.deepEqual([status.status, status.stdout, status.stderr], [1, '', 'failed (storage full)\n'],
    'status names the full archive');
});

test('temporary Windows merge queue eviction probe', () => {
  if (process.platform === 'win32' && process.env.GITHUB_EVENT_NAME === 'merge_group') {
    assert.fail('Fabraik public cutover probe #4: intentional Windows merge group failure');
  }
});
