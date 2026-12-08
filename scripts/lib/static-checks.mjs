// static-checks.mjs — installs pinned ShellCheck and actionlint, verified by SHA-256, and runs them over the
// repository's tracked shell scripts and workflow files. Node built-ins only: installed jobs run no `npm ci`.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const gh = (repo, tag, file) => `https://github.com/${repo}/releases/download/${tag}/${file}`;
const asset = (tool, version, url, sha256) => Object.freeze({ tool, version, url, sha256 });

/** Each tool's pinned release asset, by tool and then by `<platform>-<arch>` key. */
export const PINS = Object.freeze({
  shellcheck: Object.freeze({
    'linux-x64': asset('shellcheck', '0.11.0', gh('koalaman/shellcheck', 'v0.11.0', 'shellcheck-v0.11.0.linux.x86_64.tar.gz'), 'b7af85e41cc99489dcc21d66c6d5f3685138f06d34651e6d34b42ec6d54fe6f6'),
    'darwin-arm64': asset('shellcheck', '0.11.0', gh('koalaman/shellcheck', 'v0.11.0', 'shellcheck-v0.11.0.darwin.aarch64.tar.gz'), '339b930feb1ea764467013cc1f72d09cd6b869ebf1013296ba9055ab2ffbd26f'),
    'win32-x64': asset('shellcheck', '0.11.0', gh('koalaman/shellcheck', 'v0.11.0', 'shellcheck-v0.11.0.zip'), '8a4e35ab0b331c85d73567b12f2a444df187f483e5079ceffa6bda1faa2e740e'),
  }),
  actionlint: Object.freeze({
    'linux-x64': asset('actionlint', '1.7.12', gh('rhysd/actionlint', 'v1.7.12', 'actionlint_1.7.12_linux_amd64.tar.gz'), '8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8'),
    'darwin-arm64': asset('actionlint', '1.7.12', gh('rhysd/actionlint', 'v1.7.12', 'actionlint_1.7.12_darwin_arm64.tar.gz'), 'aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f'),
    'win32-x64': asset('actionlint', '1.7.12', gh('rhysd/actionlint', 'v1.7.12', 'actionlint_1.7.12_windows_amd64.zip'), '6e7241b51e6817ea6a047693d8e6fed13b31819c9a0dd6c5a726e1592d22f6e9'),
  }),
  psscriptanalyzer: Object.freeze({
    'win32-x64': asset('PSScriptAnalyzer', '1.25.0', gh('PowerShell/PSScriptAnalyzer', '1.25.0', 'PSScriptAnalyzer.1.25.0.nupkg'), '14e634c828eb98efb9f40b2918ba90f139ed5eccdf663a2a747736d996995d60'),
  }),
});

const SUPPORTED = ['linux-x64', 'darwin-arm64', 'win32-x64'];
const FETCH_TIMEOUT_MS = 120_000;
/** sysexits EX_TEMPFAIL: the checks could not run, which is not a finding. */
const COULD_NOT_RUN_EXIT = 75;

/** The checks could not run at all: an unsupported platform or a pinned tool's failed download, and nothing else. */
class CouldNotRun extends Error {
  /** @param {string} cause */
  constructor(cause) {
    super(`static-checks: could not run: ${cause}`);
  }
}

/** Throws CouldNotRun for a platform without pinned tools. @param {string} platform @param {string} arch */
function platformKey(platform, arch) {
  const key = `${platform}-${arch}`;
  if (!SUPPORTED.includes(key)) {
    throw new CouldNotRun(`${key} is not supported; supported: ${SUPPORTED.join(', ')}`);
  }
  return key;
}

/** @param {Record<string, string | undefined>} env @param {string} platform @param {string} home */
export function cacheRoot(env, platform, home) {
  if (platform === 'win32') {
    if (!env.LOCALAPPDATA) throw new Error('static-checks: LOCALAPPDATA is not set, so the download cache has no home');
    return path.join(env.LOCALAPPDATA, 'fabraik', 'static-checks');
  }
  const base = platform === 'darwin' ? path.join(home, 'Library', 'Caches') : env.XDG_CACHE_HOME || path.join(home, '.cache');
  return path.join(base, 'fabraik', 'static-checks');
}

const sha256Of = (/** @type {Buffer} */ bytes) => createHash('sha256').update(bytes).digest('hex');

/** @param {string} url */
async function httpsFetch(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Returns the path of a private copy, inside `runDir`, of the pinned archive. The bytes hashed are the bytes written,
 * so extraction reads exactly what was verified. A pin whose URL is not https is refused before the cache or the
 * network is touched. A fetch that throws is CouldNotRun; a refused URL or a digest mismatch is a plain error, since a
 * refused download is a finding.
 * @param {{ tool: string, version: string, url: string, sha256: string }} pin
 * @param {{ root: string, runDir: string, fetch?: (url: string) => Promise<Buffer> }} options
 */
export async function verifiedArchive(pin, { root, runDir, fetch = httpsFetch }) {
  if (!pin.url.startsWith('https://')) {
    throw new Error(`static-checks: ${pin.tool} ${pin.version} URL ${pin.url} is not https; only https downloads are allowed`);
  }
  const cached = path.join(root, pin.sha256);
  /** @type {Buffer | undefined} */
  let bytes = await readFile(cached).catch((err) => {
    if (err.code === 'ENOENT') return undefined;
    throw err;
  });
  if (bytes && sha256Of(bytes) !== pin.sha256) {
    await rm(cached, { force: true });
    bytes = undefined;
  }
  if (!bytes) {
    try {
      bytes = await fetch(pin.url);
    } catch (err) {
      throw new CouldNotRun(`could not download ${pin.tool} ${pin.version} from ${pin.url}: ${/** @type {Error} */ (err).message}`);
    }
    const actual = sha256Of(bytes);
    if (actual !== pin.sha256) {
      throw new Error(`static-checks: ${pin.tool} ${pin.version} digest ${actual} does not match pinned ${pin.sha256}; nothing was installed`);
    }
    await mkdir(root, { recursive: true });
    const temporary = path.join(root, `${pin.sha256}.${process.pid}.tmp`);
    await writeFile(temporary, bytes);
    await rename(temporary, cached);
  }
  const privateCopy = path.join(runDir, path.basename(new URL(pin.url).pathname));
  await writeFile(privateCopy, bytes, { mode: 0o600, flag: 'wx' });
  return privateCopy;
}

/** Runs a program and returns its result; a program that cannot start throws. */
function run(command, args, cwd, env) {
  const result = spawnSync(command, args, { cwd, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new Error(`static-checks: could not run ${command}: ${result.error.message}`);
  return result;
}

const SHELLS = new Set(['sh', 'bash', 'dash', 'ksh']);
const WORKFLOW = /^(src\/)?\.github\/workflows\/.+\.ya?ml$/;
const POWERSHELL = /\.(ps1|psm1|psd1)$/i;

/** Whether a first line is a shebang naming a shell, directly or as the first argument of `env`. */
function isShellShebang(line) {
  if (!line.startsWith('#!')) return false;
  const [program = '', argument = ''] = line.slice(2).trim().split(/\s+/);
  const name = (word) => word.split('/').pop();
  return SHELLS.has(name(program) === 'env' ? argument : name(program));
}

/** First line of a file, or undefined when it is gone from the working tree. */
async function firstLine(file) {
  let handle;
  try {
    handle = await open(file, 'r');
  } catch (err) {
    if (/** @type {NodeJS.ErrnoException} */ (err).code === 'ENOENT') return undefined;
    throw err;
  }
  try {
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(256), 0, 256, 0);
    return buffer.toString('utf8', 0, bytesRead).split('\n', 1)[0];
  } finally {
    await handle.close();
  }
}

/**
 * Tracked regular files by analyzer kind; symlinks and submodules are not files to analyse.
 * @param {string} cwd
 */
export async function trackedFiles(cwd) {
  const listed = run('git', ['ls-files', '-z', '-s'], cwd, process.env);
  if (listed.status !== 0) throw new Error(`static-checks: git ls-files failed: ${listed.stderr}`);
  const shell = [];
  const powershell = [];
  const workflows = [];
  for (const entry of listed.stdout.split('\0').filter(Boolean)) {
    const mode = entry.slice(0, entry.indexOf(' '));
    const file = entry.slice(entry.indexOf('\t') + 1);
    if (mode === '120000' || mode === '160000') continue;
    const line = await firstLine(path.join(cwd, file));
    if (line === undefined) continue;
    if (WORKFLOW.test(file)) workflows.push(`./${file}`);
    else if (POWERSHELL.test(file)) powershell.push(`./${file}`);
    else if (file.endsWith('.sh') || isShellShebang(line)) shell.push(`./${file}`);
  }
  return { shell, powershell, workflows };
}

async function extract(archive, into, platform) {
  await mkdir(into);
  const tar = platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const result = run(tar, [platform === 'win32' ? '-xf' : '-xzf', archive, '-C', into], into, process.env);
  if (result.status !== 0) throw new Error(`static-checks: could not extract ${path.basename(archive)}: ${result.stderr}`);
}

/** Where the executable sits inside each pinned archive: ShellCheck's tarballs nest it one folder down. */
function binaryIn(dir, tool, platform) {
  const exe = platform === 'win32' ? `${tool}.exe` : tool;
  return tool === 'shellcheck' && platform !== 'win32' ? path.join(dir, 'shellcheck-v0.11.0', exe) : path.join(dir, exe);
}

/** Prints a tool's output and reports whether it passed. */
function report(result) {
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  return result.status === 0;
}

// Fixed command text: paths and the module location arrive through the environment, never in this text. Any exception,
// including a module that cannot load, exits 2 with the line the caller shows.
const POWERSHELL_COMMAND = [
  "$ErrorActionPreference = 'Stop'",
  'try {',
  '  Import-Module -Name $env:FABRAIK_PSSA_MODULE -ErrorAction Stop',
  '  $found = 0',
  '  foreach ($file in @($env:FABRAIK_PSSA_FILES | ConvertFrom-Json)) {',
  '    foreach ($record in @(Invoke-ScriptAnalyzer -Path ([WildcardPattern]::Escape($file)) -ErrorAction Stop)) {',
  "      Write-Output ('{0}:{1}: {2}: {3}' -f $file, $record.Line, $record.RuleName, $record.Message)",
  '      $found++',
  '    }',
  '  }',
  '  if ($found -gt 0) { exit 1 }',
  '  exit 0',
  '} catch {',
  "  Write-Output ('static-checks: PSScriptAnalyzer could not run: ' + $_.Exception.Message)",
  '  exit 2',
  '}',
].join('\n');

/**
 * Runs PSScriptAnalyzer, loaded from `modulePath`, over absolute PowerShell file paths; Windows only.
 * @param {string[]} files @param {{ modulePath: string, cwd: string }} options
 */
export function runPowerShellCheck(files, { modulePath, cwd }) {
  const env = { ...process.env, FABRAIK_PSSA_MODULE: modulePath, FABRAIK_PSSA_FILES: JSON.stringify(files) };
  return run('pwsh', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', POWERSHELL_COMMAND], cwd, env);
}

/**
 * @typedef {{ cwd: string, platform?: string, arch?: string, env?: Record<string, string | undefined>, home?: string, fetch?: (url: string) => Promise<Buffer> }} CheckOptions
 */

/**
 * Runs the checks over the repository at `cwd` and returns the process exit code: 0 clean, 1 on any finding, and 75
 * with one `static-checks: could not run:` stderr line when the checks could not run and found nothing before that. A
 * finding outranks a later could-not-run: the line is still printed and the code is 1. Every other error propagates.
 * @param {CheckOptions} options
 */
export async function runStaticChecks({ cwd, platform = process.platform, arch = process.arch, env = process.env, home = homedir(), fetch }) {
  let ok = true;
  try {
    const key = platformKey(platform, arch);
    const { shell, powershell, workflows } = await trackedFiles(cwd);
    const checkPowerShell = powershell.length > 0 && platform === 'win32';
    if (powershell.length > 0 && !checkPowerShell) {
      process.stderr.write(`static-checks: PowerShell scripts not checked on ${platform}: PSScriptAnalyzer runs only on Windows, in the Run the static checks step of the required check's Windows installed lane or npm run lint on a Windows machine.\n`);
    }
    if (shell.length === 0 && workflows.length === 0 && !checkPowerShell) return 0;

    const root = cacheRoot(env, platform, home);
    const runDir = await mkdtemp(path.join(tmpdir(), 'static-checks-'));
    try {
      if (checkPowerShell) {
        const moduleDir = path.join(runDir, 'psscriptanalyzer');
        await extract(await verifiedArchive(PINS.psscriptanalyzer[key], { root, runDir, fetch }), moduleDir, platform);
        const modulePath = path.join(moduleDir, 'PSScriptAnalyzer.psd1');
        ok = report(runPowerShellCheck(powershell.map((file) => path.resolve(cwd, file)), { modulePath, cwd })) && ok;
      }
      // actionlint's ShellCheck integration hangs on Windows for a run block larger than a pipe buffer, so Windows leaves
      // workflow run blocks to Linux and macOS and says so.
      const workflowShell = platform !== 'win32';
      const shellcheckDir = path.join(runDir, 'shellcheck');
      let shellcheck = '';
      if (shell.length > 0 || (workflows.length > 0 && workflowShell)) {
        await extract(await verifiedArchive(PINS.shellcheck[key], { root, runDir, fetch }), shellcheckDir, platform);
        shellcheck = binaryIn(shellcheckDir, 'shellcheck', platform);
      }
      // The user's own ShellCheck settings must not change the verdict: the direct run takes --norc and both runs drop
      // SHELLCHECK_OPTS in any letter case, since Windows matches environment names regardless of case (actionlint's
      // integration reads no rc file).
      const shellcheckEnv = Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== 'SHELLCHECK_OPTS'));
      if (shell.length > 0) ok = report(run(shellcheck, ['--norc', '--format=gcc', ...shell], cwd, shellcheckEnv)) && ok;
      if (workflows.length > 0) {
        if (!workflowShell) {
          process.stderr.write("static-checks: shell in workflow run blocks not checked on win32: actionlint's ShellCheck integration hangs on Windows on a run block larger than a pipe buffer; Linux and macOS check it.\n");
        }
        const actionlintDir = path.join(runDir, 'actionlint');
        await extract(await verifiedArchive(PINS.actionlint[key], { root, runDir, fetch }), actionlintDir, platform);
        const actionlint = binaryIn(actionlintDir, 'actionlint', platform);
        ok = report(run(actionlint, ['-no-color', `-shellcheck=${workflowShell ? shellcheck : ''}`, '-pyflakes=', ...workflows], cwd, shellcheckEnv)) && ok;
      }
    } finally {
      await rm(runDir, { recursive: true, force: true });
    }
    return ok ? 0 : 1;
  } catch (err) {
    if (!(err instanceof CouldNotRun)) throw err;
    process.stderr.write(`${err.message}\n`);
    return ok ? COULD_NOT_RUN_EXIT : 1;
  }
}
