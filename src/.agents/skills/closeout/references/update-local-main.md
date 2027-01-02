# Update local main

This file is part of the `closeout` skill.

After a merge, during resume intake or at a Herdr Coordinator's root check, advance local `main` automatically
when safe.
This standing authority covers only a fast-forward local update and removal of the verifier-only worktree it
creates; it does not authorise pushes or any other branch or worktree removal. A skipped update does not block
independent cleanup or work selection.

For [automatic reconciliation](../../resume/references/coordinator-runtime.md#automatic-reconciliation),
the sole Coordinator runs the sweep from verified target code before `follow-main`. An incomplete sweep
refers the scope for judgment. After movement it verifies the clean target and re-enters through refreshed
code before board reads or starts. For an enrolled clone it uses verified Home code throughout.

The automatic check inspects each incoming commit against its first parent, including both sides of renames.
It refers changes to runtime settings, hooks, gates, shared Codex contracts and guard dependencies for the
activation judgment in step 3, including their `src/` equivalents. For the generated manifest it needs the
fetched rebuild declaration and [hash-only proof](../../resume/references/deliver.md#generated-manifest-overlap)
to judge by the changed sources alone. A commit's change to `.agents/factory-settings.json` is no activation hold where
the file is the commit's only change, is on both sides at one mode, both pass the settings check and `defaultJobRuntime`
is its only difference. Any other guarded change in the range, or anything unreadable or unknown, still holds. A
referral pauses automatic advancement and fresh starts in scope. Apply the existing manual checks below to resolve it.

1. Use the caller's just-fetched recorded `origin/main` target when available; otherwise fetch with
   `git fetch --no-prune origin main` and record the fetched commit. Load this procedure, `AGENTS.md`, and `resume`
   from that commit under the Instruction reuse rule in the `resume` skill's "Before intake" before applying it.
   A failed fetch leaves freshness unavailable: preserve local state and stop before board operations.
   For a verified coordinated Herdr job, marked by `FABRAIK_COORDINATED_JOB=1` at launch, follow
   [Project root](../../resume/references/herdr-job.md#project-root).
2. Record `refs/heads/main`, inspect `git worktree list --porcelain` and require
   `git merge-base --is-ancestor <recorded-local-main> <recorded-origin-main>`. If local `main` is missing, ahead
   or divergent, retain it and report why. A checkout must be clean, available, free of an operation in progress
   and free of another task's ownership. Reconcile active or resumable tasks and their exact worktree or assigned
   checkout from trusted runtime activity and the job/worktree inventory. Clean status, branch lists, folder
   references, absence of open files or descendants, and a removal-helper verdict do not establish that the
   checkout is free of task ownership or active use. For a Herdr Coordinator root check, the Coordinator is the task
   requesting the write. Check all other root holders and the activity of project jobs and holders of registered
   project job worktrees. A blocked runtime still uses the project. Defer if another task owns or uses `main`,
   actual use cannot be resolved, or observations conflict.
   Before step 3 or 4, drain. The shared contracts are the capability marker, `CAPABILITIES` in
   `scripts/lib/workflow-pin.mjs`, and, for Claude Code, the `hooks` of `.claude/settings.json`, that script itself and
   the delivery-lane contract test, and for Codex every path in `CODEX_SHARED_CONTRACTS`. Compare each live or retained
   pinned job's own version, for its own runtime's contracts, with the fetched `main` of the repository that owns that
   version: the home's for a home's job, and otherwise this repository's. Compare this repository's local `main` with
   its own fetched `main`, for either runtime's, where there is a job record with no pin, a job of a project the home
   coordinates, a `ready.json` reservation or a watcher record. Compare them for Codex's too where a Codex job of this
   repository is pinned. Where a compared contract changes, defer and report the holder's own reason; a change to the
   delivery-lane contract also defers on a retained receipt and goes to the owner.
   A job record whose workflow claim is damaged, or a comparison that cannot be read, leaves the root untouched and
   reports why. A pinned Claude job on Linux or Windows whose live processes
   are all inside its own registered worktree, with its recorded launch bound to its canonical workflow copy and a
   version that declares settled root advance, is settled and holds nothing; on Windows its own `launch-job`
   launcher, proven to be waiting on that job's Claude, may instead stay in the project root. On Linux its own
   `-wait` timer holds nothing either. On Linux a pinned Codex job is settled the same way, its `-wait` timer included,
   when its version also declares Codex hook dispatch, its stored copy verifies, its binding, tab and live process are
   proven and its checkout witness matches its worktree. Codex may stay at the root it was launched at, and so may a
   childless direct child of it that is exactly `codex-code-mode-host` or `node_repl`, runs a root-owned image no one
   else can write and has no file open at or below that root or the root being updated. No process of that job may have
   open a file the update changes in the root being updated, the update may not change `scripts/gates/stop` in the root
   the job was launched at, and a home's job must still be in its bound tab after its processes are read, which are then
   read once more. An open file since deleted or replaced does not hold by itself; a tracked file missing from the root
   does. On a home's own update while the home has no registered job worktree, a settled enrolled-project job
   on Linux also settles past a process other than its terminal whose working-folder link fails with `EACCES`, or reads
   `/proc/<number>/fdinfo` and fails to resolve with `ENOENT`, as Chromium's sandbox leaves it, when every parent from
   that process up to and including the job terminal either works inside
   the job's worktree or is itself such a process of that job, as Chromium's renderers under its sandboxed zygote
   are. Such a process with that verified chain in any other settled job holds the root and names its
   process, stage and error code; one without that chain, or outside a settling job, leaves the root untouched and
   reports its terminal, process, stage and error code. Any other live pinned job, a live Codex job on Windows and every
   live job on macOS holds, and the reason names what is missing. The pinned jobs this protects are described under
   [the guard and capability activation procedure](../../shared-files/SKILL.md#guard-and-capability-activation).
   Where this machine's `${XDG_CONFIG_HOME:-~/.config}/fabraik/lead.json` configures `workers`, a home's `main`
   advances only through the Coordinator's `follow-main` in step 3. The manual fast-forward and `update-ref` routes
   cannot see a worker's jobs, so defer them.
   For the Coordinator, go to step 5 if `main` is checked out elsewhere or has no checkout.
3. When `main` is checked out, corroborate a passive folder reference with native working-directory, open-file
   and process-tree observations. A runtime-spawned noninteractive helper with verified identity and runtime
   ownership may keep `main` as its working directory when step 2 cleared task ownership and use, and
   fresh native observations show only the folder reference, with no work by the helper or its descendants in that
   checkout. Do not infer helper eligibility from its process name alone. A per-helper runtime idle status is
   unnecessary in that case. Active file access, a running command in the checkout, or an unresolved descendant
   defers. For an app, require a directly observed passive view or trusted runtime activity evidence for its
   user-facing window or view; this applies to that view, not its noninteractive helpers. An interactive shell is idle
   when step 2 cleared task ownership and use and fresh readings of that exact holder, `lsof -nP -p <pid>`
   and `ps -ww -A -o pid=,ppid=,pgid=,tpgid=,tty=,args=`, show it is an idle shell as
   [the retained targets rules](retained-targets.md) define one: its only file in the checkout is its working
   directory, it has no child process, it leads its terminal's foreground process group and it was started with
   nothing to run. These readings cannot tell a shell at its prompt from one running only builtins in the foreground,
   such as a typed `read` or a loop of builtins, so the update passes that over too. Otherwise require a trusted
   runtime tab observation matched to the exact holder that explicitly reports nothing running, such as the desktop
   app's `list_terminal_tabs` when it can identify the tab. Defer when neither shows the shell idle, as where `lsof` or
   `ps` cannot run, without typing into it. A verified passive reference can accompany an eligible update. Removal
   holds govern removal.

   Inspect tracked, untracked and ignored files for incoming file or directory collisions. Leave active, dirty,
   unavailable, uncertain or collision-bearing checkouts intact. Never switch, reset, stash or clean one to make it
   eligible. Defer without asking the owner to quit an app, stop a session, or move a terminal. Leave unrelated
   sessions alone. Immediately before the write, recheck exact ownership, activity, branch, tip, operation state
   and status.

   For the Coordinator, run `sweep` first, under its own authorisation, with the verifier step 5 selects. Then apply
   step 2's holds. Where incoming commits carry a guard with the capability it bounds, report the
   [activation hold](../../shared-files/SKILL.md#guard-and-capability-activation) and go to step 5. While the
   Coordinator reports an activation hold, it starts no fresh job; resumes and closeouts continue.
   With the preflight clear, use step 5 to select and verify a checkout at the recorded target before the write.
   Confirm that the verifier checkout provides the Coordinator command `follow-main` shown below. If the verifier
   evidence or the command is unavailable, report why, keep the root intact and finish step 5. Repeat the immediate-write recheck after
   selecting the verifier. As the sole Coordinator, run
   `node "<absolute-verifier-path>/scripts/coordinator.mjs" follow-main <recorded-local-main> <recorded-origin-main>`
   with the project root as the command's working directory and the recorded full commit IDs. It rechecks the job
   inventory and root state under the start lock. Exit 0 says it advanced or was already current. Exit 7 gives a
   verified hold, exit 1 means unavailable evidence or an unauthorized caller, and exit 2 means invalid arguments.
   Use the command's reason and finish step 5.

   A home coordinator updating the root of an enrolled project runs the home's
   `node scripts/coordinator.mjs follow-main --project <name> <recorded-local-main> <recorded-origin-main>` from the
   home root, the home's verified root being the verifier; every recheck above is unchanged. For a project's
   incoming commits it runs the verified home code's `sweep --project <name>`, then step 2's holds and this step's
   activation check for that project, then that `follow-main`. An activation hold found there is that project's.

   For the ordinary checked-out `main` update, follow
   [the separate guard and capability activation procedure](../../shared-files/SKILL.md#guard-and-capability-activation)
   when the commits carry a guard together with the capability it bounds.
   Use `git -C <main-worktree> merge --ff-only --no-overwrite-ignore <recorded-origin-main>` for the fast-forward.
4. When no worktree checks out `main` and no active task owns it, recheck the inventory and use
   `git update-ref refs/heads/main <recorded-origin-main> <recorded-local-main>`. The expected old commit protects
   against concurrent movement. This advances only an unoccupied branch ref; it does not refresh files in a root
   checkout on another branch, whose verifier checkout is selected in step 5.
5. After an update, verify local `main` equals the recorded target and, when a checkout was updated, that it
   remains clean. Use that refreshed checkout as the verifier. A Coordinator root confirmed eligible and already
   clean at the target serves as the verifier without a refresh. In other cases without a refreshed `main` checkout,
   select a verifier at the recorded target for the Coordinator's `sweep` and step 3 call, selected before the
   sweep runs, or for board operations. Reuse a
   verifier already selected this run or a usable existing isolated checkout first. Otherwise create a fresh
   verifier-only worktree without duplicating a job. If none is available, report board freshness unavailable and
   do not execute stale board operations. Require the selected verifier's `HEAD` to equal the recorded target
   and its checkout to be clean before running its code.
   During resume and a Coordinator root check, remove any verifier-only worktree this run created with
   `git worktree remove <path>` at the end of the same run, after its last use. This includes a worktree created
   for the Coordinator's `sweep` and step 3 call even if the refreshed root becomes the verifier. During closeout, retain
   that verifier until closeout step 5's job cleanup has finished, then remove it in the same run with
   `git worktree remove <path>`. A reused existing checkout is left alone. Report the old and new commits, or the
   precise preserved path, branch and reason. For the Coordinator, follow
   [Root check](../../resume/references/herdr-lead.md#root-check) for reporting. Leave conflicts or refusals untouched.
