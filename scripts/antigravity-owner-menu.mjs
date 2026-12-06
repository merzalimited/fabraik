#!/usr/bin/env node
// Antigravity PreToolUse(ask_question) hook: hands the coordinated Antigravity Coordinator's native question to the owner's
// queue panel and returns the answer as a deny reason. owner-menu.mjs owns the ask and decision contract. Antigravity runs
// this in the plugin folder, so the operating root is the folder holding this script's `scripts` folder. Every other call,
// and any failure, prints nothing and exits 0, so the native menu shows.
import { execFile, execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { gitEnvironment, longRealpath } from './lib/factory-sync.mjs';
import { antigravityOwnerMenu } from './lib/owner-menu.mjs';

const entry = Date.now();
const env = process.env;
const operatingRoot = fileURLToPath(new URL('..', import.meta.url));
const MAX_INPUT = 1024 * 1024;

const command = (program) => (args) => new Promise((done) => {
  execFile(program, args, {
    cwd: operatingRoot, env, encoding: 'utf8', maxBuffer: MAX_INPUT, timeout: 5000, killSignal: 'SIGKILL',
  }, (error, stdout, stderr) => {
    done({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout, stderr: stderr || (error?.message ?? '') });
  });
});

async function main() {
  if (env.FABRAIK_COORDINATED_COORDINATOR !== '1') return;
  const chunks = [];
  let length = 0;
  for await (const chunk of process.stdin) {
    length += chunk.length;
    if (length > MAX_INPUT) return;
    chunks.push(chunk);
  }
  const payload = JSON.parse(Buffer.concat(chunks, length).toString('utf8'));
  // owner-menu.mjs holds the payload cwd to the enabled Herdr root, so this holds that root to the tree running this hook.
  if (typeof payload?.cwd !== 'string' || longRealpath(payload.cwd) !== longRealpath(operatingRoot)) return;
  process.stdout.on('error', () => {});
  await antigravityOwnerMenu(payload, {
    env, hc: command('hc'), herdrApp: command('herdr-app'), now: Date.now, sleep: delay, entryTime: entry, platform: process.platform,
    git: (args) => execFileSync('git', args, { cwd: operatingRoot, env: gitEnvironment(5000), encoding: 'utf8', stdio: 'pipe', timeout: 5000, killSignal: 'SIGKILL' }),
    writeDecision: (output) => new Promise((sent, failed) => {
      process.stdout.write(JSON.stringify(output) + '\n', (error) => (error ? failed(error) : sent(undefined)));
    }),
  });
}

await main().catch(() => {});
