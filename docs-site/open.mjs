// Installs the site packages, builds the site as a local build, serves it on a free local port and opens the browser at
// its address: npm --prefix docs-site run docs:open. The build sees none of the hosted inputs, so it needs no account.
// It takes no arguments and writes nothing outside docs-site/. If the browser cannot open, it prints the address and
// keeps serving. Exit status: 1 refused or a step failed, 2 an argument was given. Ctrl+C ends it through the default
// SIGINT, with no handler.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const site = path.dirname(fileURLToPath(import.meta.url));
const HOSTED_INPUTS = ['FABRAIK_DOCS_PUBLISHED', 'FABRAIK_DOCS_RELEASE', 'FABRAIK_DOCS_FACTS'];

/** The command that opens an address in the browser of `platform`, as `process.platform` names it. */
export function openerFor(platform) {
  if (platform === 'darwin') return 'open';
  if (platform === 'win32') return 'explorer.exe';
  return 'xdg-open';
}

function run(args, env) {
  const result = spawnSync(process.execPath, args, { cwd: site, env, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${args.join(' ')} failed${result.error ? `: ${result.error.message}` : ''}`);
}

async function open() {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error('npm_execpath is not set; run it as npm --prefix docs-site run docs:open');
  run([npm, 'ci', '--ignore-scripts'], process.env);
  const buildEnv = { ...process.env };
  for (const name of HOSTED_INPUTS) delete buildEnv[name];
  run(['build.mjs'], buildEnv);
  // Imported only now: it needs the packages the install above provides.
  const { builtSiteDirectory, serveBuiltSite } = await import('./serve.mjs');
  const { address } = await serveBuiltSite();
  console.log(`Serving ${builtSiteDirectory} at ${address}`);
  const opener = openerFor(process.platform);
  const unopened = (reason) => console.error(`docs:open: could not open a browser (${reason}); open ${address} yourself.`);
  const child = spawn(opener, [address], { detached: true, stdio: 'ignore' });
  child.on('error', (error) => unopened(error.message));
  // explorer.exe reports failure even after it opens the address, so only the other platforms read the status.
  child.on('exit', (code, signal) => {
    if (code !== 0 && process.platform !== 'win32') unopened(code === null ? `${opener} ended by ${signal}` : `${opener} exited with status ${code}`);
  });
  child.unref();
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.length > 2) {
    console.error('usage: npm --prefix docs-site run docs:open (it takes no arguments)');
    process.exitCode = 2;
  } else {
    try {
      await open();
    } catch (error) {
      console.error(`docs:open: ${/** @type {Error} */ (error).message}`);
      process.exitCode = 1;
    }
  }
}
