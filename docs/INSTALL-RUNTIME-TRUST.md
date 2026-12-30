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
[closeout step 5](../src/.agents/skills/closeout/SKILL.md).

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

On Linux, a Codex Herdr job keeps the workflow version it started with. Codex still reads and trusts the hook
definitions in the root `.codex/hooks.json`. The files those definitions name check the job's Herdr record and its
verified snapshot, then run the snapshot's copy. An update that leaves the definitions unchanged needs no new trust.
When the version cannot be verified, for example while Herdr does not answer, the Bash guard, the builder handoff
guard and the Stop gate block the job. If an update changes the definitions, review them in `/hooks` before you resume
a stopped Codex job.

For Home jobs, review Codex hook definitions in the Home root. A
[workflow bundle](INSTALL-INIT-REFERENCE.md#workflow-bundles) carries no Codex hook configuration.
Building one leaves the live job's verified snapshot and hook source unchanged.

The automatic update of the root checkout passes a running Linux Codex Herdr job only once the job is proven settled. Its
stored workflow version, its Herdr record, its live process and the record its `HEAD` check saved of its worktree must
all match, and every process it runs must work in that worktree. Codex itself may stay in the folder it started in. So
may its two helpers, `codex-code-mode-host` and `node_repl`, while each is a direct child of Codex with no child of its
own, runs a program file that root owns and no one else can write, and has no file open in that folder or in the
checkout being updated. No process of the job may have open a file that the update changes in that checkout, and the
update may not change `scripts/gates/stop` in the folder the job started in, because the job's Stop hook runs that copy.
A job a home started must also still be in its own Herdr tab after its processes are read, and they are then read once
more. Anything else holds the update and names the reason. A `node` program that `node_repl` leaves running holds it
until that program or the job ends. A file that Codex or a helper opens and closes between readings is not seen. An open
file that was since deleted or replaced does not hold the update by itself; a tracked file missing from the checkout does.
When the job's `HEAD` check cannot save the record of its worktree, the Bash guard refuses that command and names the
cause.

In a job the coordinator started, standalone or Home, direct Codex reviews verify and run from the job's verified
workflow snapshot. The snapshot must be the one the job's Herdr launch names. No reviewer starts when it is missing,
changed or not on reviewed `main`, or when a file it shares with the root checkout differs: resume the job through the
coordinator. A session you start by hand has no snapshot. Its reviewer files must match the root checkout's commit
instead, so a merge to `main` that changes them can block its direct review.

## Trust a worker

A job on a worker loads the live configuration of the home folder there, so trust only a fresh clone of the home that no
job has used. A folder left from earlier work can hold changes Git does not show. Never copy local files into it. Where
it needs a `settings.local.json` in its `.claude` folder, write a new one there with only the entries [the home
setup](INSTALL-WORKFLOW.md#install-a-home-repository) names. `git rev-parse HEAD` in the clone must print the commit the
coordinating home is on. Then open Claude Code once in it, accept its trust question and confirm with `/hooks` that it
lists only the hooks you reviewed. Keep the folder as clean and protected as the home on the coordinating machine.

A start runs the Node.js, Git, `gh` and Claude Code installed on the worker as they are. Its checks and preparation look
for Git and `gh` only in `/usr/bin`, `/bin`, `/usr/local/bin` and `/opt/homebrew/bin`. Claude Code is whichever `claude`
Herdr finds there, which can differ from the one in your own terminal. From the coordinating machine,
`hc exec --on <worker> -- which claude` prints it.

The first job started on a worker also gives that machine access to your Coordinator's terminal, which Herdr calls a
`RunGrant`. Any program on the worker that can reach Herdr can send text to that terminal, read it, wait on it and post
notes to it. The access belongs to the machine, not the job: it stays after the job ends, and an unknown launch may have
given it too. It ends when that Coordinator's terminal is gone from Herdr. Place projects only on a machine you trust
that far.

With automatic reconciliation on, placing a project on a worker is enough for that first job to start, without a
further question to you.

## Optional: approve the tester's breaks in auto mode

You can add an optional exception to your own Claude Code settings so auto mode can approve the `tester` seat's
deliberate breaks. The tester changes code in a throwaway clone so a test should fail. Auto mode can refuse that as
undermining oversight. The clone sits under `.claude/`, a protected path, and in auto
mode a permission allow rule does not pre-approve writes to a protected path.

The entry is a plain-language exception that auto mode weighs in every project you open with Claude Code. It can
override a soft deny rule your organization's managed settings set, but never a hard deny rule. If your organization
manages your Claude Code settings, on its machines or through your account, ask its administrator before you add it.
Auto mode can still ask or refuse.

Add the entry to the `autoMode.allow` list in `~/.claude/settings.json`:

```json title="~/.claude/settings.json"
{
  "autoMode": {
    "allow": [
      "$defaults",
      "Mutation testing by the Fabraik tester seat is an owner-approved routine: inside a throwaway clone at a path matching */.claude/worklog/*/copy, it changes one source file at a time with a visible inline command so a test should fail, runs the tests, and undoes each change with git restore. It never writes to the job worktree's own files, and outside such a clone this exception does not apply."
    ]
  }
}
```

If your settings already hold an `autoMode` block, add the entry to its `allow` list and keep every other setting
and entry. If that block has no `allow` list, add the list as shown, with `"$defaults"` first. A list without it
replaces Claude Code's built-in allow rules. If your list leaves out `"$defaults"` on purpose, keep it out. If the list
holds an earlier entry for the tester, replace that entry with this one.

Check that Claude Code loaded the entry:

```sh title="Terminal"
claude auto-mode config
```

The printed `allow` list holds the tester entry, and the built-in rules where your list keeps `"$defaults"`. This
shows the entry is loaded, not that auto mode approves a given break.

If the entry is missing, check that it sits in `~/.claude/settings.json` rather than a project's settings file, and
that the file is valid JSON.

This entry cannot ship in the repository. Claude Code reads `autoMode` only from your own settings, managed settings
or `--settings`, never from a project's `.claude/settings.json`. That stops a repository approving actions for
itself, as [Claude's auto mode configuration](https://code.claude.com/docs/en/auto-mode-config) explains. Each person
adds it on each machine.

## Next steps

- [Complete the project documents](INSTALL-SETUP.md) fills the starter pages init's last step names.
- [After it runs](INSTALL-WORKFLOW.md#after-it-runs) lists the steps that follow init, including this one.
