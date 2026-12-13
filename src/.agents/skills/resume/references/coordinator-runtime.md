# Coordinator runtime

This file is part of the `resume` skill. [herdr-lead.md](herdr-lead.md) points here, under **Coordinator**, before
any coordinator open and at an Antigravity Coordinator's startup.

Append `--runtime claude` or `--runtime codex` to choose for one open, or `--runtime antigravity` where
`coordinator.runtime` on fetched `main` is `antigravity`. In Fabraik Queue's **Decisions** view,
a project's dock row, once opened, shows **Saved default**. Under **Choose for this session**, use
**Open Claude Code once** or **Open Codex once** where the runtime is installed, and **Open Antigravity once**
where the saved default is `antigravity` and Herdr lists `agy` installed. The opener returns exit 5 for a
running or starting coordinator. Close that session before choosing again. The opener replaces a verified stopped
tab. Claude Code uses `coordinator.model` and `coordinator.effort` from fetched `main`, and so does Antigravity,
defaulting to `gemini-4-neon-high` at `medium`; a Claude Code session started under a saved Antigravity setting uses
`opus` at `medium` instead. Codex uses its own model and effort settings. Antigravity starts as `agy --mode auto` under
the `fabraik-guard` plugin's git guard, and asks before commands where auto mode is unavailable. Auto mode tries each
shell command in Antigravity's terminal sandbox first. An Antigravity Coordinator runs each host-only coordination
command directly with `BypassSandbox: true` instead: `hc`, `herdr-app`, `gh`, `node scripts/coordinator.mjs`, and a
command that reaches another repository through the network or folders outside the workspace, such as
`node scripts/board.mjs --all --project <name>` run from a home's root. These need the Herdr socket, the network or
folders outside the workspace, which the sandbox withholds. Every other command, a read of a file inside the workspace
included, still tries the sandbox first. The Coordinator keeps `--mode auto` and its safety classifier, which still
checks each bypassed command. Its `ask_question` waits through the plugin's question hook, reports `working` and appears
in the Inbox. To answer in the tab instead, the owner presses Esc there, which cancels the turn and clears the Inbox
item, and types the answer; at the deadline the native menu shows in the tab.
