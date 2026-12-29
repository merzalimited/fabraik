// Run from the Home root. Only the fixed distribution supplies the launcher and its imports.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { constants } from 'node:os';
import { resolveWorkflowCommand } from './scripts/lib/workflow-bundle.mjs';

async function run(file, args) {
  const child = spawn(process.execPath, [file, ...args], { stdio: 'inherit' });
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'];
  const forward = (signal) => child.kill(signal);
  for (const signal of signals) process.on(signal, forward);
  const [code, signal] = await once(child, 'exit').finally(() => {
    for (const name of signals) process.off(name, forward);
  });
  if (signal) {
    process.kill(process.pid, signal);
    // Node ignores some signals, including SIGPIPE.
    process.exitCode = 128 + constants.signals[signal];
  } else process.exitCode = code;
}

const [action, command, ...args] = process.argv.slice(2);
if (action !== 'run' || !command) {
  console.error('usage: node fabraik-run.mjs run scripts/<command>.mjs [args...]');
  process.exitCode = 2;
} else {
  try {
    await run(await resolveWorkflowCommand(process.cwd(), command), args);
  } catch (cause) {
    console.error(`fabraik-run: ${/** @type {Error} */ (cause).message}`);
    process.exitCode = 1;
  }
}
