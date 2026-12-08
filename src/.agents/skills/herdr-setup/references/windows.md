# Setting up Herdr on Windows

On Windows, `herdr-setup` adds the repository to the queue panel, opens the project's coordinator, and writes one
per-user Run value so the coordinator comes back at each logon.

## Before setup

1. Install Herdr with its official PowerShell installer: `irm https://releases.herdr.dev/app/install.ps1 | iex`.
   Run it from a terminal outside any agent session.
2. Install Claude Code and the GitHub CLI, and sign in to both as the user who will work on the repository. Setup reads
   the login from `gh api user`, so it stops where `gh` is not signed in.
3. Open Herdr from the Start menu and leave it open, so a core runs. Setup refuses where none answers.
4. Run `herdr-setup` and `herdr-check` from step 4 of SKILL.md, at the repository's root checkout.

## Enable automatic root updates

The coordinator uses a per-user observer when it needs to verify activity in a live Herdr terminal and the project
has registered job worktrees. Install 64-bit Python and run these PowerShell commands as the account that runs the
coordinator.

```powershell
$observer = Join-Path ([Environment]::GetFolderPath('UserProfile')) '.local\share\fabraik\root-observer'
python -m venv $observer
& (Join-Path $observer 'Scripts\python.exe') -I -m pip --isolated install --only-binary=:all: --no-deps 'psutil==7.2.2'
```

If the observer is unavailable when needed, the coordinator keeps the current `main` and reports that it could not
verify terminal worktree activity.

## What setup writes

Setup writes a logon shim, `logon-<hash>.cmd`, in the Herdr home's `fabraik-queue` folder, and beside it
`logon-<hash>.cmd.sha256`, the SHA-256 of the shim. The shim runs `node` with the distribution's
`fabraik.mjs herdr-login --target <repository> --login <login>`. Setup then writes the Run value
`Fabraik coordinator <folder> <hash>` under `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`, whose data is only
the quoted path of the shim, well under the 260 characters Windows runs. `<folder>` is the repository folder's name
and `<hash>` the first 8 hex characters of the SHA-256 of the repository path, so each repository has its own value
and shim.

In a Home, one value serves every coordinated project, so setup also deletes the Run value of each coordinated project
whose clone is on this machine, once the Home's own is in place. Setup skips a project whose clone is not on this machine and leaves any Run value it has.

## At logon

Each logon opens a console window that shows the opener's lines. The opener opens Herdr where no window answers, waits
up to 120 seconds for it, starts the coordinator in its tab and closes the window. On a failure the window stays open
with the cause until Enter.

The shim names the distribution it was written from, which therefore stays in place. After an update, run setup
again from the new distribution; until then `herdr-check` prints `restart: not done` and says the shim differs from
the one setup writes.

## What the check reports

`herdr-check` on Windows prints `core`, `panel`, `coordinator`, `notifications` and `restart`.
`restart` is `done` only where the Run value holds the shim's quoted path, the shim and its recorded hash exist, the
shim still matches that hash and it is the shim setup would write now; a shim edited since setup reads
`not done` and names it. Notifications run on
Linux only, so that line reads `off (notifications run on Linux only)`, and off is not a failure. In a Home, `restart` is `not done` while a coordinated project's own Run value remains, and
names it; rerun setup to delete it.

## Removal

Delete the value for the repository, where `<name>` is the value's full name, then delete its shim and hash record
from the Herdr home's `fabraik-queue` folder:

```bat
reg delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "<name>" /f
```

## Running and delivering jobs

Jobs and paired reviews work on Windows as on Linux; [cross-review](../../cross-review/SKILL.md#run-the-pair)
describes the native Windows Antigravity availability limit. Windows has no user IDs, file modes or execute bit, so
the lane skips those checks there and, like the cap lock, keeps its folders inside the user profile and refuses one
outside it. Resuming a
recorded job session reads its workflow version from the job's label, as for a shell Herdr restored on Linux; it is not
yet proven on Windows.

## What is proven

The proof covers an administrator account delivering one Claude Code job to merge; a standard account running the
coordinator is unproven. Codex as the coordinator runtime on Windows
is built but unproven.
