import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { longRealpath } from '../lib/factory-sync.mjs';
import { SAMPLES, assertHostileDrift, assertHostileLint, assertInstalledSuite, assertRepeatedInit, installSample, runSample, runSampleGit, sampleSandbox, seedInstalledHazards, snapshot } from './init-fixture.mjs';

const CLI = fileURLToPath(new URL('../fabraik.mjs', import.meta.url));
const SENTINEL = 'CUSTOMER-ISOLATION-SENTINEL-45';
let contaminated;
const cleanups = [];
after(() => { for (const cleanup of cleanups) cleanup(); });

// Minimal named-seat relay and native index protocol, as in the review-pair command fixtures.
const NATIVE_CODEX = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const env = process.env;
fs.writeFileSync(path.join(env.REVIEW_MARKS, process.pid + '.started'), '');
const result = process.argv[process.argv.indexOf('-o') + 1];
const dir = path.basename(path.dirname(result));
const seat = dir === 'primary' ? 'reviewer' : 'reviewer-supplemental';
const task = seat.replaceAll('-', '_');
const agentPath = '/root/' + task;
const prompt = fs.readFileSync(0);
fs.writeFileSync(path.join(env.REVIEW_MARKS, dir + '.stdin'), prompt);
const message = prompt.toString('utf8').split('\nBEGIN REVIEW DISPATCH\n')[1];
const charter = fs.readFileSync(path.join('.codex', 'agents', seat + '.toml'), 'utf8');
const model = charter.match(/^model = "([^"]+)"/m)[1];
const effort = charter.match(/^model_reasoning_effort = "([^"]+)"/m)[1];
const now = new Date();
const timestamp = now.toISOString();
const epoch = now.getTime().toString(16).padStart(12, '0');
const threadId = (role) => epoch.slice(0, 8) + '-' + epoch.slice(8) + '-7000-8000-'
  + (dir === 'primary' ? '1' : '2') + '0000000000' + role;
const launcher = threadId('1');
const child = threadId('2');
const date = timestamp.slice(0, 10);
const time = timestamp.slice(11, 19).replaceAll(':', '-');
const sessions = path.join(env.CODEX_HOME, 'sessions', ...date.split('-'));
fs.mkdirSync(sessions, { recursive: true });
const row = (type, payload) => JSON.stringify({ timestamp, type, payload });
const rollout = (id, source, rows) => {
  const file = path.join(sessions, 'rollout-' + date + 'T' + time + '-' + id + '.jsonl');
  fs.writeFileSync(file, [row('session_meta', { id, timestamp, source }), ...rows].join('\n') + '\n');
  return file;
};
const review = JSON.stringify({ findings: [], dismissed: [], failure_trace: 'installed ' + dir }) + '\n\nreview delivered in full\n';
const launcherFile = rollout(launcher, 'exec', [
  row('response_item', { type: 'function_call', name: 'spawn_agent', call_id: 'spawn',
    arguments: JSON.stringify({ task_name: task, agent_type: seat, fork_turns: 'none', message }) }),
  row('event_msg', { type: 'item_completed', thread_id: launcher,
    item: { type: 'SubAgentActivity', id: 'spawn', kind: 'started', agent_thread_id: child, agent_path: agentPath } }),
  row('response_item', { type: 'function_call_output', call_id: 'spawn', output: JSON.stringify({ task_name: agentPath }) }),
]);
const childFile = rollout(child, { subagent: { thread_spawn: {
  parent_thread_id: launcher, agent_path: agentPath, agent_role: seat,
} } }, [
  row('turn_context', { turn_id: 'review', model, effort }),
  row('event_msg', { type: 'task_complete', turn_id: 'review', last_agent_message: review }),
]);
const index = new DatabaseSync(path.join(env.CODEX_SQLITE_HOME, 'state_5.sqlite'), { timeout: 5000 });
index.exec('BEGIN IMMEDIATE;'
  + 'CREATE TABLE IF NOT EXISTS threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, agent_path TEXT);'
  + 'CREATE TABLE IF NOT EXISTS thread_spawn_edges (parent_thread_id TEXT NOT NULL, child_thread_id TEXT PRIMARY KEY);');
const addThread = index.prepare('INSERT INTO threads VALUES (?, ?, ?)');
addThread.run(launcher, launcherFile, null);
addThread.run(child, childFile, agentPath);
index.prepare('INSERT INTO thread_spawn_edges VALUES (?, ?)').run(launcher, child);
index.exec('COMMIT');
index.close();
fs.writeFileSync(result, review);
console.log(JSON.stringify({ type: 'thread.started', thread_id: launcher }));
console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message',
  text: 'Named Codex seat completed: ' + seat + ' (' + agentPath + ')' } }));
`;

function assertWindowsReviewPair(t, sample) {
  runSampleGit(sample, 'add', '--all');
  runSampleGit(sample, 'commit', '--quiet', '--no-verify', '-m', 'Commit the fresh installation');
  assert.equal(runSampleGit(sample, 'status', '--porcelain'), '');
  assert.match(runSampleGit(sample, 'rev-parse', '--verify', 'origin/main^{commit}'), /^[0-9a-f]{40}$/);

  const card = join(sample.root, 'card.md');
  const plan = join(sample.root, 'plan.md');
  const npmBin = join(sample.root, 'npm global bin');
  const entry = join(npmBin, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  const codexHome = join(sample.root, 'codex-home');
  const launchMarks = join(sample.root, 'launch-marks');
  const refusalMarks = join(sample.root, 'refusal-marks');
  for (const dir of [dirname(entry), codexHome, launchMarks, refusalMarks]) mkdirSync(dir, { recursive: true });
  writeFileSync(card, '# Installed review pair\n\nRead the supplied card.\n');
  writeFileSync(plan, 'The approved installed sample plan.\n');
  writeFileSync(join(npmBin, 'codex.cmd'), '@rem inert lookup marker\r\n');
  writeFileSync(entry, NATIVE_CODEX);

  const env = { ...sample.env };
  // Node selects the first sorted spelling when a Windows child environment contains duplicate keys.
  const pathKey = Object.keys(env).sort().find((key) => /^path$/i.test(key));
  assert.ok(pathKey, 'the sample needs a PATH for Git');
  const gitPath = env[pathKey];
  for (const key of Object.keys(env)) {
    if (/^(path|pathext|codex_home|codex_sqlite_home|review_marks)$/i.test(key)) delete env[key];
  }
  const run = (marks) => runSample(sample, process.execPath, [
    'scripts/review-pair.mjs', '--issue', '1', '--attempt', 'a1', '--card', card,
    '--plan', plan, '--pending', 'none', '--settled', 'none', '--evidence', 'none',
  ], { env: { ...env, PATH: '"' + npmBin + '"' + delimiter + gitPath, PATHEXT: '.CMD;.EXE',
    CODEX_HOME: codexHome, CODEX_SQLITE_HOME: codexHome, REVIEW_MARKS: marks } });

  const paired = run(launchMarks);
  assert.equal(paired.status, 0, paired.diagnostic);
  assert.match(paired.stdout, /^reviewer: relay-valid .* native-verified\r?$/m);
  assert.match(paired.stdout, /^reviewer-supplemental: relay-valid .* native-verified\r?$/m);
  const worklog = join(sample.target, '.claude', 'worklog');
  const branch = runSampleGit(sample, 'branch', '--show-current');
  const attempt = join(worklog, branch + '-cross-review', 'a1');
  for (const dir of ['primary', 'supplemental']) {
    const output = join(attempt, dir);
    assert.deepEqual(readFileSync(join(launchMarks, dir + '.stdin')), readFileSync(join(output, 'prompt.md')), dir);
    assert.equal(JSON.parse(readFileSync(join(output, 'review.md'), 'utf8').split('\n')[0]).failure_trace, 'installed ' + dir);
  }
  assert.equal(runSampleGit(sample, 'status', '--porcelain'), '');

  runSampleGit(sample, 'switch', '--quiet', '-c', 'installed-junction');
  const outside = join(sample.root, 'outside-attempt');
  mkdirSync(outside);
  symlinkSync(outside, join(worklog, 'installed-junction-cross-review'), 'junction');
  const refused = run(refusalMarks);
  assert.equal(refused.status, 2, refused.diagnostic);
  assert.match(refused.stderr, /must be a physical directory to keep review files inside the job/);
  assert.deepEqual(readdirSync(outside), [], 'the junction target must stay empty');
  assert.deepEqual(readdirSync(refusalMarks), [], 'the refused attempt must start no reviewer');
  t.diagnostic('native Windows review pair: installed Codex launch and junction refusal passed');
}

for (const { name } of SAMPLES.slice(0, 2)) {
  test(`installed factory: ${name}`, async (t) => {
    // Keep the contaminated first sample alive until the fresh second sample observes isolation.
    const sample = installSample(name === 'empty' ? { after: (cleanup) => cleanups.push(cleanup), diagnostic: (line) => t.diagnostic(line) } : t, name);
    assertRepeatedInit(sample);
    if (name === 'empty') {
      const reviewPair = runSample(sample, process.execPath, ['scripts/review-pair.mjs']);
      assert.equal(reviewPair.status, 2, reviewPair.diagnostic);
      assert.match(reviewPair.stdout + reviewPair.stderr, /usage: node scripts\/review-pair\.mjs/);
      if (process.platform === 'win32') assertWindowsReviewPair(t, sample);
      const stockGuideRow = '| [AI-WORKFLOW.md](AI-WORKFLOW.md) | explanation | The front page of the shared workflow guide, with a routing table to its topic pages. |';
      const index = readFileSync(join(sample.target, 'docs/README.md'), 'utf8');
      assert.ok(!index.includes(stockGuideRow), 'fresh installation retained the stock workflow guide index row');
      contaminated = sample;
      writeFileSync(join(sample.target, SENTINEL), SENTINEL);
      writeFileSync(join(sample.target, '.git', SENTINEL), SENTINEL);
    }
    if (name === 'existing-manual' && contaminated) {
      assert.equal(readFileSync(join(contaminated.target, SENTINEL), 'utf8'), SENTINEL);
      assert.equal(readFileSync(join(contaminated.target, '.git', SENTINEL), 'utf8'), SENTINEL);
      assert.notEqual(sample.target, contaminated.target);
      assert.equal(existsSync(join(sample.target, SENTINEL)), false);
      assert.equal(existsSync(join(sample.target, '.git', SENTINEL)), false);
    } else if (name === 'existing-manual') {
      t.diagnostic('Cross-sample isolation needs both empty and existing-manual samples; this focused run checks existing-manual only.');
    }
    if (name === 'existing-manual') {
      seedInstalledHazards(sample);
      assertHostileLint(sample);
      await assertHostileDrift(sample);
    }
    assertInstalledSuite(t, sample, name);
    if (name === 'existing-manual') {
      const settingsPath = join(sample.target, '.agents/factory-settings.json');
      const settings = readFileSync(settingsPath);
      writeFileSync(settingsPath, '{invalid JSON\n');
      const corrupt = snapshot(sample.target);
      const refused = runSample(sample, process.execPath, [CLI, 'init', '--target', sample.target, '--answers', sample.answersPath, '--yes'], { env: sample.initEnv });
      assert.equal(refused.status, 1, refused.diagnostic);
      assert.match(refused.stdout + refused.stderr, /factory-settings\.json: is not valid JSON/);
      assert.deepEqual(snapshot(sample.target), corrupt);
      writeFileSync(settingsPath, settings);
    }
  });
}

test("sample sandbox: a local push succeeds where the remote's object paths pass Windows' 260-character limit", (t) => {
  // Git works under the long form of a short-named temporary folder, so the root is sized there: near 185 characters only the remote's loose-object paths pass 260, so the push meets the limit on the receiving side alone.
  const longTemp = longRealpath(tmpdir());
  const name = 'long-path'.padEnd(Math.max(9, 185 - longTemp.length - '/fabraik-installed--XXXXXX'.length), 'x');
  const sample = sampleSandbox(t, name, { hostile: false, replies: undefined });
  assert.ok(join(longRealpath(sample.remote), 'objects', 'tmp_objdir-incoming-XXXXXX', 'ab', 'x'.repeat(38)).length > 260, 'the remote path is too short to pass the limit');
  assert.ok(join(longRealpath(sample.target), '.git', 'objects', 'ab', 'x'.repeat(38)).length < 260, "the sample's own object paths reach the limit");
  writeFileSync(join(sample.target, 'pushed.txt'), 'pushed\n');
  runSampleGit(sample, 'add', 'pushed.txt');
  runSampleGit(sample, 'commit', '--quiet', '-m', 'Push past the path limit');
  runSampleGit(sample, 'push', '--quiet', 'origin', 'HEAD:refs/heads/long-path');
  assert.equal(runSampleGit(sample, '--git-dir', sample.remote, 'rev-parse', 'refs/heads/long-path'), runSampleGit(sample, 'rev-parse', 'HEAD'));
});
