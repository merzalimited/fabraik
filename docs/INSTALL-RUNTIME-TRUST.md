---
description: Start each selected runtime with its supported permission settings and trust the installed project, so Fabraik's hooks can guard its work. Launch each runtime from the installed repository root.
---

# Set runtime permissions and trust

Start each selected runtime with its supported permission settings and trust the installed project, so Fabraik's
hooks can guard its work. Launch each runtime from the installed repository root.

These are the supported command-line settings for [the install walkthrough](INSTALL-WORKFLOW.md). Confirm the active
settings in each new session.

## Start Claude Code in auto mode

Start the session in auto mode:

```sh title="Terminal"
claude --permission-mode auto
```

Claude Code opens an interactive session, and where auto mode is available, its mode indicator says auto.

After you review the repository, accept workspace trust. Then [confirm trust and hooks](#confirm-trust-and-hooks).

The trust prompt lists the eight commands that `.claude/settings.json` approves in advance. Each lets a session run
one routine workflow command without asking you first:

| Command | What the session uses it for |
|---|---|
| `node scripts/board.mjs *` | Read the board |
| `node scripts/board-move.mjs *` | Move a card to another column |
| `node scripts/board-add.mjs *` | Put a new card on the board |
| `node scripts/merge-watch.mjs *` | Wait for a pull request to merge, reading GitHub on events, through one forwarding webhook it creates on the repository and removes when it ends; it runs the installed `gh-webhook` extension (`gh extension install cli/gh-webhook`, any version) under the owner's GitHub login |
| `gh pr ready *` | Mark a job's pull request ready |
| `gh pr merge --auto --squash --delete-branch *` | Queue the squash auto-merge, after your yes to push |
| `git worktree add .claude/worktrees/*` | Create a job's worktree |
| `gh pr merge --squash --delete-branch --match-head-commit *` | Merge a Herdr job's pull request at the exact head its review named |

These approvals only remove a prompt. The git guard still refuses what it refuses, and the owner gates still need your
answer.

Project settings cannot select auto mode for you. If your model or managed policy makes auto unavailable, resolve that
with your runtime administrator before you continue. Use neither `acceptEdits` (Accept edits) nor `bypassPermissions`,
and never `--dangerously-skip-permissions` for Fabraik work. Auto still evaluates actions and may ask or refuse; it
does not grant push authorization.
[Claude's permission-mode reference](https://code.claude.com/docs/en/permission-modes) explains selection and
availability. For cleanup-specific activation and recovery, follow
[closeout step 5](../.agents/skills/closeout/SKILL.md).

## Start Codex with workspace write

Use workspace write access with approvals on request:

```sh title="Terminal"
codex --sandbox workspace-write --ask-for-approval on-request
```

Codex opens an interactive session in the project.

After you review the project, trust it in the onboarding prompt. If it starts untrusted or read-only, use
`/permissions` to review the workspace choice. If managed settings enforce a different boundary, stop. Review and trust
the current hook definitions through `/hooks`, because project trust alone does not approve every hook. Then
[confirm trust and hooks](#confirm-trust-and-hooks).

Do not use Full access, `danger-full-access`, `--yolo` or `--dangerously-bypass-approvals-and-sandbox`.
[Official OpenAI security guidance](https://learn.chatgpt.com/docs/agent-approvals-security) explains workspace
boundaries and project trust. This walkthrough uses the sandbox flags. Do not combine them with beta
`default_permissions` / `[permissions]` profiles, which are a separate
[configuration route](https://learn.chatgpt.com/docs/permissions).

## Confirm trust and hooks

Each session shows its settings. In Claude Code, the mode indicator says auto. In Codex, `/status` shows the current
project as a writable workspace with `workspace-write` and `on-request`. In both, `/hooks` shows the active hooks.

Trust is local to each machine and runtime. After a relevant definition changes, repeat hook review, as
[the runtime guide](../workflow/AI-WORKFLOW-runtimes.md#on-native-windows) explains. Runtime hooks have
[documented Windows limits](../workflow/AI-WORKFLOW-runtimes.md#failure-modes). A green installed test does not prove the
interactive runtime activated them.

## Next steps

- [Complete the project documents](INSTALL-SETUP.md) fills the starter pages init's last step names.
- [After it runs](INSTALL-WORKFLOW.md#after-it-runs) lists the steps that follow init, including this one.
