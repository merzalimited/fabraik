// Shared fake `gh` scaffold for the gh-calling CLI tests.
//
// Reached through `BOARD_TOOLKIT_GH`, never the search path: on Windows `execFile("gh")` resolves
// only `gh.exe` through CreateProcess, so an extensionless stand-in dropped on the search path is
// never run and the test silently reaches LIVE GitHub instead. The override carries an argv prefix,
// so the stand-in runs as `<node> <shim>` and needs no shell, no executable bit and no search-path
// edit.
//
// Owns only the plumbing: a temporary directory, the shim file, per-run calls files, the
// environment carrying the override, and the preload below. Each test file supplies its own `gh` script source, so reply
// behaviour and call-log format stay with the test that asserts on them. The source runs as
// CommonJS, so it may `require`; a leading shebang is ignored, as it is for any Node entry point.
//
// Keys in `env(extra)` override the helper's defaults, the override variable included. The second
// argument is a list of key names, `env(extra, ['GH_TOKEN'])`, deleted after that composition, so a
// credential-absence test can state the key is absent instead of omitting it and inheriting
// whatever the ambient environment exports. Inherited coordinated-job variables are dropped, so a
// caller that needs one sets it through `extra`.
//
// `writeProgramPreload` is for a command that must run with no override variable: a `node --import`
// preload that records the programs it starts with `spawnSync` or `execFileSync`, sends a plain `gh`
// to the stand-in, and can stage the machine states its options name.
//
// Recurring cost: negligible — one mkdtemp and one file write per importing test file, and one file
// write per preload.
// Removal condition: retire when the gh-calling CLI tests stop faking `gh`.

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

// A test run inside a coordinated Herdr job would otherwise hand the job's own markers to the child,
// which then takes the coordinated-job route.
const isJobVariable = (name) =>
  ['FABRAIK_COORDINATED_JOB', 'FABRAIK_WORKFLOW_ROOT', 'PRE_APPROVED_RUN_SESSION', 'PRE_APPROVED_RUN_CARD', 'PRE_APPROVED_RUN_REPO'].includes(name) ||
  name.startsWith('HC_') ||
  name.startsWith('HERDR_');

// The same plumbing for any external command reached through an argv-override variable: `variable`
// names the override and `file` the shim, a `.cjs` name whose stem also names the calls files.
function installFakeTransport(prefix, script, { variable, file }) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  // .cjs so the script source may `require`, whatever the nearest package.json declares.
  const shim = join(root, file);
  writeFileSync(shim, script);
  // What a caller must hold in the environment for a call to reach this shim.
  const override = JSON.stringify([process.execPath, shim]);

  let runCount = 0;
  return {
    // A fresh calls path per run, never reused, so one run's log cannot satisfy another run's
    // "no external call happened" assertion.
    newCallsFile: () => join(root, `${basename(file, '.cjs')}-calls-${runCount++}`),
    env: (extra = {}, removeKeys = []) => {
      // `extra` is a plain object of overrides. Spreading anything else silently removes nothing:
      // an array or a string adds junk index keys and leaves the named key in place, and a Set or a
      // Map contributes nothing at all.
      if (
        extra === null ||
        typeof extra !== 'object' ||
        Object.getPrototypeOf(extra) !== Object.prototype
      ) {
        throw new Error(
          `extra must be a plain object of overrides; pass the removal list as the second argument, env({}, [...]), got: ${extra === null ? 'null' : typeof extra}`,
        );
      }
      // Array-only, because the other iterable shapes fail quietly: a string deletes its characters
      // and a Map deletes a stringified pair, so the test still passes while removing no key.
      if (!Array.isArray(removeKeys)) {
        throw new Error(
          `removeKeys must be an array of key names, got: ${removeKeys === null ? 'null' : typeof removeKeys}`,
        );
      }
      const inherited = { ...process.env };
      for (const name of Object.keys(inherited)) if (isJobVariable(name)) delete inherited[name];
      /** @type {NodeJS.ProcessEnv} */
      const composed = { ...inherited, [variable]: override, ...extra };
      for (const key of removeKeys) delete composed[key];
      return composed;
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

export function installFakeGh(prefix, ghScript) {
  return installFakeTransport(prefix, ghScript, { variable: 'BOARD_TOOLKIT_GH', file: 'gh.cjs' });
}

// Writes into `folder` a preload for `node --import <url>`. In that process each program started with
// `spawnSync` or `execFileSync` is recorded with its arguments and the `PATH`, `GIT_*`,
// `BOARD_TOOLKIT_GH`, `DEVELOPER_DIR` and `GH_PAGER` values it is given; a plain `gh` runs the argv `gh`
// instead, or is not found where none is given; and a `git --no-lazy-fetch version` by the full path of a
// folder in `tooOld` fails as a Git older than that option does, and in `passing` succeeds, whether or not
// that folder has a Git. Every other call runs the real program. Right after the first call that has the
// argument `after.word`, the argv `after.run` runs once, unrecorded. Each address in `routes` is read
// from the folder it names by a `git` call that has the argument `fetch`, whose record keeps the words it
// was called with. `platform` replaces the one the process reports. `programs()` reads the record.
/** @param {string} folder @param {{ gh?: string[], tooOld?: string[], passing?: string[], after?: { word: string, run: string[] }, routes?: Record<string, string>, platform?: string }} options */
export function writeProgramPreload(folder, { gh, tooOld = [], passing = [], after, routes = {}, platform }) {
  const routeWords = Object.entries(routes).flatMap(([address, path]) => ['-c', `url.${path}.insteadOf=${address}`]);
  const log = join(folder, 'programs');
  const preload = join(folder, 'preload.mjs');
  writeFileSync(preload, `import childProcess from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { basename, dirname } from 'node:path';

const { log, gh, tooOld, passing, after, routeWords, platform } = ${JSON.stringify({ log, gh, tooOld, passing, after, routeWords, platform })};
if (platform) Object.defineProperty(process, 'platform', { value: platform });
const realSpawnSync = childProcess.spawnSync;
let changed = false;
const carried = (name) => name === 'PATH' || name.startsWith('GIT_') || name === 'BOARD_TOOLKIT_GH' || name === 'DEVELOPER_DIR' || name === 'GH_PAGER';

for (const method of ['spawnSync', 'execFileSync']) {
  const real = childProcess[method];
  childProcess[method] = (file, ...rest) => {
    const args = Array.isArray(rest[0]) ? rest[0] : [];
    const options = (Array.isArray(rest[0]) ? rest[1] : rest[0]) ?? {};
    const given = options.env ?? process.env;
    const env = Object.fromEntries(Object.entries(given).filter(([name, value]) => carried(name) && value !== undefined));
    appendFileSync(log, JSON.stringify({ file, args, env }) + '\\n');
    const text = (value) => (options.encoding && options.encoding !== 'buffer' ? value : Buffer.from(value));
    const probed = basename(file) === 'git' && args.join(' ') === '--no-lazy-fetch version' ? dirname(file) : undefined;
    if (passing.includes(probed)) {
      const stdout = text('git version 2.45.0\\n');
      return method === 'spawnSync' ? { status: 0, signal: null, stdout, stderr: text('') } : stdout;
    }
    if (tooOld.includes(probed)) {
      const failed = { status: 129, signal: null, stdout: text(''), stderr: text('unknown option: --no-lazy-fetch\\n') };
      if (method === 'spawnSync') return failed;
      throw Object.assign(new Error('Command failed: ' + file + ' ' + args.join(' ')), failed);
    }
    if (file === 'gh' && !gh) {
      const error = Object.assign(new Error(method + ' gh ENOENT'), { code: 'ENOENT', syscall: method + ' gh', path: 'gh' });
      if (method === 'spawnSync') return { error, status: null, signal: null, stdout: null, stderr: null };
      throw error;
    }
    const routed = basename(file) === 'git' && args.includes('fetch');
    const result = file === 'gh' ? real(gh[0], [...gh.slice(1), ...args], options)
      : routed ? real(file, [...routeWords, ...args], options) : real(file, ...rest);
    if (after && !changed && args.includes(after.word)) {
      changed = true;
      const done = realSpawnSync(after.run[0], after.run.slice(1), { encoding: 'utf8' });
      if (done.status !== 0) throw new Error('the arranged change failed: ' + (done.error?.message ?? done.stderr));
    }
    return result;
  };
}
syncBuiltinESMExports();
`);
  return {
    url: pathToFileURL(preload).href,
    /** @returns {{ file: string, args: string[], env: Record<string, string> }[]} */
    programs: () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []),
  };
}
