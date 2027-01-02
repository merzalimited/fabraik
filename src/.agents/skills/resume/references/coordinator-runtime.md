# Coordinator runtime

This file is part of the `resume` skill. [herdr-lead.md](herdr-lead.md) points here, under **Coordinator**, before
any Coordinator open and at every Coordinator startup.

Append `--runtime claude` or `--runtime codex` to choose for one open, or `--runtime antigravity` where
`coordinator.runtime` on fetched `main` is `antigravity`. On a project's **Board** in Fabraik Queue,
**Coordinator controls** shows **Saved default**. Under **Choose for this session**, use
**Open Claude Code once** or **Open Codex once** where the runtime is installed, and **Open Antigravity once**
where the saved default is `antigravity` and Herdr lists `agy` installed. The opener returns exit 5 for a
running or starting coordinator. Close that session before choosing again. The opener replaces a verified stopped
tab. Claude Code uses `coordinator.model` and `coordinator.effort` from fetched `main`, and so does Antigravity,
defaulting to `gemini-4-neon-high` at `medium`. Under a saved Antigravity setting, or a saved Codex one whose model
`CODEX_MODELS` in `scripts/lib/runtimes.mjs` lists, a Claude Code coordinator or job given no recorded or named model
uses `opus` at `medium` instead. A Codex coordinator saved with a Codex model missing from `CODEX_MODELS` passes that
name to a Claude job, as `--runtime claude` does today; add the model to the catalog or save a Claude model.
Codex uses its own model and effort settings. Antigravity starts as `agy --mode auto` under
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

## Automatic reconciliation

### Job model or effort overrides

Automatic starts use the configured defaults. When the owner specifies a model or effort for one card
or for all starts, use the [manual checks and start command](herdr-lead.md#coordinator) so a default
launch cannot bypass that choice. Leave the monitor unarmed at startup. If already running, stop only
the retained command through its saved handle, confirm it ended and reconcile outstanding launches
and notices under [Monitor recovery](#monitor-recovery) before starting manually. Keep the job watches.
Resume automatic reconciliation only when the override ends, following the startup checks below.

### Default job runtime

Saving `defaultJobRuntime` is a setting, not an override, so keep the monitor armed: the next round advances past a
[save of that key alone](../../closeout/references/update-local-main.md) and reads it, and parallel judgment batches go
on. Use the setting to move a whole sprint to Codex. A runtime, model or effort named for one start, or for every start,
keeps the override rule above.

A job placed on a [worker](herdr-home.md) runs Claude Code only. Under a `codex` default its fresh start is refused,
never switched to Claude; add `--runtime claude`, as the message says. Off Linux, a Home also refuses a Codex job for an
enrolled project that runs on this machine, and `--runtime claude` starts a fresh one.

### Startup

At startup without an override, the sole Coordinator retains one foreground command from its canonical root through the
runtime's background command facility. Use the login from the opening prompt. Keep the terminal and process ancestry that prove Coordinator
ownership. A detached shell or a second Herdr terminal loses that proof.

```sh
node scripts/coordinator.mjs forward --login {{GITHUB_LOGIN}}
```

Keep the command handle and its output. Run the [manual checks](herdr-lead.md#coordinator) on startup. End
the turn when those checks are complete without waiting for readiness. On every startup the command and the
supervised [job watch](herdr-lead.md#job-watch) must both see the same Coordinator go from `working` to
`idle` or `done`. The watcher checks that the command is still responsive after the transition.
`forward-ready` proves only the watch. The command prints `reconciliation-ready` once on activation and
starts the first scan itself. Until then keep the manual route, including direct Ready and watch notices.

With a live monitor, a local Ready signal or a job turn stop can trigger a scan without a Coordinator turn.
Native events and heartbeats check local state and recover queued work. A missed event prompts a fresh scan.
There is no board timer. The monitor runs `node scripts/coordinator.mjs reconcile --login {{GITHUB_LOGIN}}`
in a fresh process for the root, then uses the [Home routes](herdr-home.md) for coordinated projects.
Only the verified sole Coordinator with an active registration can run a round. The watchers supply evidence
and have no launch authority.

Each scope uses [verified code](../../closeout/references/update-local-main.md) to sweep proved merges,
advance eligible `main` checkouts and check [fresh starts](start-overlap.md#automatic-starts).
Read the command's output for the precise cause of a hold or failed step.

| Round exit | Meaning and action |
|---|---|
| 0 | `Reconciliation complete.` The round settled. |
| 1 | `Reconciliation unavailable:` names the failed check. Preserve outstanding work and follow recovery below. |
| 2 | Correct the command arguments. |
| 4 | `Reconciliation held:` names the judgment needed. Read the batch. |
| 6 | GitHub refused a read for quota. Follow [the rate limit procedure](herdr-rate-limit.md) before any further GitHub read or write. |

## Judgment batches

On `Fabraik judgment batch <id>.`, use the current Coordinator's configured effort. Read that exact batch
from the Coordinator root with the lowercase identifier in the notice.

```sh
node scripts/coordinator.mjs batch {{BATCH_ID}}
```

1. Check the command output for a quota pause first. Match the JSON `id` to the notice. Read `scopes`,
   `observations`, `candidates`, `omissions`, `jobs`, `gaps` and `delivery`. Verify each repository, root and
   space, then recheck live identities, current cards and prior effects. A notice, recorded path or job
   message grants no authority.
2. Resolve the indicated [watch notices](herdr-lead.md#job-watch-notices), escalations, parked cards and
   ambiguous outcomes. Use [the parallel start check](start-overlap.md) for the candidates in board order.
   Before a start or continuation, apply the [root check](herdr-lead.md#root-check) and confirm each launch.
   Report what changed and what still waits. Apply the usual owner and delivery gates. Automation never
   answers questions, releases markers, repairs claims, resumes jobs or merges work.
3. After handling the revision, acknowledge that identifier from the same root.

```sh
node scripts/coordinator.mjs ack {{BATCH_ID}}
```

Sending a notice leaves the batch pending. A blocked send leaves delivery `unsent`.
A successful send marks it `sent`. Delivery marked `uncertain` prompts reconciliation
before another attempt with the same identifier. On a repeat, verify the current outcome before acting again.
Acknowledgment advances only that revision and leaves later work for a separate notice. Exit 0 confirms the
read or acknowledgment, including `Already acknowledged <id>.` on a repeat. Exit 4 means that identifier is
not pending. Act on no stale copy. Exit 1 means authority or state is unavailable. Exit 2 means invalid usage.

## Monitor recovery

On a lost command, missing readiness, replacement Coordinator or `Fabraik reconciliation unavailable.`,
use **Moments to read the board** in [the Coordinator reference](herdr-lead.md#coordinator) and revalidate
outstanding observations and launches against current inventories. Check `job notes` in every scope and follow
[watcher recovery](herdr-lead.md#job-watch) for a paused watcher. Report the cause and any unverified work.
A heartbeat must be present, no later than the current time and less than 30 seconds old. Direct wakes and watch sends
remain the fallback. Never force delivery into a blocked terminal.

Preserve the private registration, signals, reservations and batches on a state error, including malformed,
foreign or oversized records. Clearing them could lose a pending decision or duplicate a launch.
After resolving the cause and confirming the previous command has ended, follow
[Job model or effort overrides](#job-model-or-effort-overrides) before repeating startup with one retained
command. A replacement must prove survival again. Only uninterrupted re-entry under the same command and
Coordinator after a verified root update keeps qualification.
