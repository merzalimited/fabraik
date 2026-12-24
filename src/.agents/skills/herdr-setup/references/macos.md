# Setting up Herdr on macOS

On macOS, the core starts from a LaunchAgent, the queue panel installs with step 3 of SKILL.md, and the project's
coordinator opens from the panel's chooser. Claude Code jobs deliver on macOS; Codex jobs do not.

## Before setup

1. Install Herdr as step 1 of SKILL.md says, from a terminal outside any agent session.
2. Install Claude Code and the GitHub CLI, and sign in to both as the user who will work on the repository.
3. Check that the account's Application Support folder is private. The delivery lane lives under it:

   ```sh
   ls -lde "$HOME/Library/Application Support"
   ```

   The folder must be owned by this account, with no access-control entry that lets another account change it.

## Start the core

Never start the core from an agent session, for the reason step 2 of SKILL.md gives. Save this LaunchAgent as
`~/Library/LaunchAgents/dev.herdr.core.plist`, with the full path to `hc` in `ProgramArguments` and, in `PATH`, the
folders that hold `node`, `gh`, `git` and `claude`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>dev.herdr.core</string>
  <key>ProgramArguments</key>
  <array>
    <string><path to hc></string>
    <string>server</string>
    <string>start</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string><folder of node>:<folder of gh>:<folder of git>:<folder of claude>:/usr/bin:/bin</string>
  </dict>
</dict>
</plist>
```

`hc server start` hands the core to launchd, and the core's terminals take the LaunchAgent's `EnvironmentVariables`,
so they carry that `PATH` and nothing else from the login. Before logging out, close Herdr and run `hc server stop`. A
machine link from another computer starts a core over SSH, with the SSH environment, as soon as the old one stops, so
remove it there with `hc machine rm <name>` until setup is done. Log out and back in. Before opening Herdr, confirm that
`launchctl print gui/$(id -u)/dev.herdr.core` shows a last exit code of 0 and that `hc exec 'printenv PATH'` prints
exactly the LaunchAgent's `PATH`.

Herdr.app does not read `launchctl setenv`. To open it on a Herdr home other than the default, run
`open -a Herdr --env HERDR_APP_HOME=<home>`, and add the same `HERDR_APP_HOME` to the LaunchAgent's
`EnvironmentVariables`, so the core's terminals agree with the app.

## Open the coordinator

Install the queue panel with step 3 of SKILL.md. Then open the project's coordinator from the Coordinator controls on its Board in the
queue panel, choosing Claude Code. The coordinator starts `Ready` cards as jobs in Claude Code.

## Claude Code's process name

Where Herdr names a Claude Code process after its version, such as `2.1.356`, Fabraik
accepts it as Claude Code for a fresh job start and for delivery only when two further signals agree: the base name
of the process's first argument is `claude`, and Herdr reports the status app `claude-code`. The chooser starts
Claude Code through the `claude` command, which gives the first; Herdr's own detection gives the second. Every other
coordinator action still refuses such a process: resuming or continuing a job, note forwarding, the root update, the
Ready wake and the sweep.

## Delivering jobs

Delivery keeps one private folder per lane under `~/Library/Application Support/fabraik-delivery`. Delivery refuses
and reserves nothing where:

- a lane folder belongs to another account: `Delivery stopped: the delivery lane directory must be owned and private.`
- a lane's lock file belongs to another account: the message ends `is not a lock file: belongs to another user`.
- a merge-watch state folder has an access control list that lets another account change it:
  `Delivery stopped: the merge-watch state directory must be physical, owned and private.`

Give the folder or file back to this account, or remove a foreign empty folder, and retry the delivery. Codex jobs do
not deliver on macOS.
