// Native resolution avoids a child process. EISDIR uses one fixed Windows bridge for both paths because RAM
// drivers can lack the volume mapping native realpath needs. Compiler files stay in one owned temporary directory.

import { spawnSync } from 'node:child_process';
import fs, { accessSync, constants, lstatSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve, win32 } from 'node:path';

const BRIDGE_SCRIPT = String.raw`$PSModuleAutoLoadingPreference = 'None'
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
try {
    Import-Module -Name "$PSHOME\Modules\Microsoft.PowerShell.Utility\Microsoft.PowerShell.Utility.psd1" -ErrorAction Stop
    $reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
    try { $paths = Microsoft.PowerShell.Utility\ConvertFrom-Json -InputObject $reader.ReadToEnd() } finally { $reader.Dispose() }
    Microsoft.PowerShell.Utility\Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;
public static class FabraikDirectoryIdentity {
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, ExactSpelling = true)]
    private static extern SafeFileHandle CreateFileW(string path, uint access, uint share, IntPtr security, uint disposition, uint flags, IntPtr template);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true, ExactSpelling = true)]
    private static extern uint GetFinalPathNameByHandleW(SafeFileHandle handle, StringBuilder path, uint capacity, uint flags);
    public static string Resolve(string path) {
        using (SafeFileHandle handle = CreateFileW(path, 0, 7, IntPtr.Zero, 3, 0x02000000, IntPtr.Zero)) {
            if (handle.IsInvalid) throw new Win32Exception(Marshal.GetLastWin32Error());
            int capacity = 256;
            while (true) {
                StringBuilder buffer = new StringBuilder(capacity);
                uint length = GetFinalPathNameByHandleW(handle, buffer, (uint)capacity, 2);
                if (length == 0) throw new Win32Exception(Marshal.GetLastWin32Error());
                if (length < capacity) return buffer.ToString();
                capacity = checked((int)length + 1);
            }
        }
    }
}
'@
    $left = [FabraikDirectoryIdentity]::Resolve($paths[0])
    $right = [FabraikDirectoryIdentity]::Resolve($paths[1])
    if ([string]::Equals($left, $right, [StringComparison]::Ordinal)) { [Console]::Write('same') } else { [Console]::Write('different') }
    exit 0
} catch {
    exit 1
}`;
const BRIDGE_COMMAND = Buffer.from(BRIDGE_SCRIPT, 'utf16le').toString('base64');

export function sameWindowsDirectory(left, right) {
  try {
    return fs.realpathSync.native(left) === fs.realpathSync.native(right);
  } catch (error) {
    if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'EISDIR') throw error;
  }
  const systemRoot = process.env.SystemRoot;
  if (!systemRoot || !win32.isAbsolute(systemRoot)) throw new Error('Windows SystemRoot is unavailable.');
  const system32 = win32.join(systemRoot, 'System32');
  const powershell = win32.join(system32, 'WindowsPowerShell', 'v1.0');
  const temporary = fs.mkdtempSync(join(tmpdir(), 'fabraik-init-identity-'));
  try {
    const executed = spawnSync(win32.join(powershell, 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-EncodedCommand', BRIDGE_COMMAND], {
      encoding: 'utf8', input: JSON.stringify([resolve(left), resolve(right)]), shell: false, cwd: temporary, timeout: 30_000,
      env: {
        SystemRoot: systemRoot, WINDIR: systemRoot, ComSpec: win32.join(system32, 'cmd.exe'),
        PATH: `${system32};${systemRoot}`, PSModulePath: win32.join(powershell, 'Modules'), TEMP: temporary, TMP: temporary,
      },
    });
    if (executed.error || executed.signal || executed.status !== 0 || !['same', 'different'].includes(executed.stdout)) {
      throw new Error('Windows directory identity could not be verified.');
    }
    return executed.stdout === 'same';
  } finally {
    try {
      fs.rmSync(temporary, { recursive: true, force: true });
    } catch {
      // eslint-disable-next-line no-unsafe-finally -- A retained compiler directory must refuse and name its owned path.
      throw Object.assign(new Error('Directory identity temporary cleanup failed.'), { identityTemp: temporary });
    }
  }
}

// The absolute path of the first executable regular file named `name` in a folder on `env.PATH`, null where none holds
// one. It runs nothing: an hc command can start a core from the caller's environment.
export function onPath(env, name) {
  for (const folder of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    try {
      const file = resolve(folder, name);
      accessSync(file, constants.X_OK);
      if (statSync(file).isFile()) return file;
    } catch {
      // Try the next folder.
    }
  }
  return null;
}

// What this machine's PATH can run, for the terminal to suggest. It runs nothing. A PATH entry may be wrapped in one pair
// of double quotes on any platform, as the review runner reads it. The Gemini routes run `agy`, so `antigravity` alone is
// reported apart.
export function installedTools(env) {
  const path = (env.PATH ?? '').split(delimiter).map((entry) => entry.replace(/^"(.*)"$/, '$1')).join(delimiter);
  const clean = { ...env, PATH: path };
  const windows = process.platform === 'win32';
  const found = (...names) => names.some((name) => (windows ? [`${name}.exe`, `${name}.cmd`] : [name]).some((file) => onPath(clean, file) !== null));
  const foundExe = (...names) => names.some((name) => onPath(clean, windows ? `${name}.exe` : name) !== null);
  const gemini = foundExe('agy');
  return {
    claude: found('claude'),
    codex: found('codex'),
    gemini,
    antigravityOnly: !gemini && foundExe('antigravity'),
    herdr: foundExe('herdr', 'herdr-app'),
  };
}

// The packs the files at the root of `target` show, for the terminal to offer as its Enter default. Only a regular file at
// the root counts, so a folder or link at a marker name and a marker below the root show nothing.
const PACK_MARKERS = [{ pack: 'typescript', markers: ['tsconfig.json'] }, { pack: 'python', markers: ['pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt'] }];
export function detectedPacks(target) {
  const held = (name) => lstatSync(join(target, name), { throwIfNoEntry: false })?.isFile() === true;
  return PACK_MARKERS.filter(({ markers }) => markers.some(held)).map(({ pack }) => pack);
}
