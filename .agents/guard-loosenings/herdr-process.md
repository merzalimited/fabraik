# Guard loosenings: Herdr coordinator and process inspection

The exact boundaries of the approved guard loosenings in this subsystem, indexed in
[the ledger](../GUARD-LOOSENINGS.md). Each boundary is the owner's approval as written and grants only what it states.

## L10

PR / Card: #930, #936, #1211

A Herdr coordinator opens with no tool denied, where before its tools denied most `gh` commands and every repository command that reaches a tracker: every `gh` and repository command is open to it, under the `auto` permission mode of Claude Code or of Antigravity, whose own classifier or reviewer may still refuse an action. The Coordinator section of [the Herdr lead reference](../../src/.agents/skills/resume/references/herdr-lead.md#coordinator) has it read the board through the coordinator commands first, run any other command when they do not answer what it needs, fix what it finds wrong in its project's cards and then tell the owner, move a card to `Ready` unasked only as the `resume` intake admits one, file a card unasked only as a suggested card in `Backlog`, remove its login and move the card to `Ready` without asking only where the card is still in `In progress` and its own dead job's transcript holds that job's successful `board-claim` result confirming the card's latest claim, leaving that job's terminal record to the owner, relay the owner's answers to its jobs in his words and answer itself only an ordinary question that asks no gate's yes and is settled whole by the card's approved outcome and criteria, his own message, a standing rule on fetched `main` or in his own words, or a choice the card leaves to agents, reporting each, ask the owner only through its question menu, and never give a gate's yes for him. No count of GitHub calls limits it or its jobs; it waits out the rate-limit refusal GitHub itself makes until the reset GitHub names. The git guard and every owner gate apply to it as to any session in the root checkout; on Antigravity the guard's refusals reach it through the `fabraik-guard` plugin hook, which refuses, asks before a settings save and never approves. The owner decided this on cards #930, #936 and #1211.

Guard test:

- `ANTI-REGRESSION: an Antigravity shell command meets the same git guard and the hook never approves` in `scripts/lib/workflow-contract.test.mjs`
- `ANTI-REGRESSION: the coordinator opens in the project space at the settings model and effort with no tool denied` in `scripts/lib/coordinator-start.test.mjs` (pins that it opens with no tool denied)
- `ANTI-REGRESSION: the git guard admits the board writes an agent takes unasked inside the project` in `scripts/lib/unsafe-git.test.mjs` (pins that the git guard admits those writes)
- Review cases: The sentences are checked in the review recorded in card #936's pull request against one allowed and one refused case each. Ready move: an owner-account `Ready when: PR #120 merges` marker, newer than the last body edit, moves the card once #120 shows `MERGED`; the same marker after #120 closed unmerged leaves it. Suggested card: `Proposed: x` filed unasked in `Backlog` is allowed; an ordinary card filed unasked waits for step 4 approval. Claim repair: a card in `In progress` whose latest claim URL ends the Free outcome of the dead job's own standalone claim command is repaired; one whose URL appears only after a `--check` call in the same command, or a card already in `Ready`, goes to the owner. Answering: a question a rule on fetched `main` settles is answered with the rule named; one only a rule on the job branch settles, or a menu holding `Yes, deliver`, goes to the owner.

## L47

PR / Card: #80, #108

On card #80 the owner approved that the Coordinator's root update advances local `main` past a pinned
Claude Code job on Linux once that job is settled, where before any live job using the root's worktree or retained
with a pin held the root. Settled means the job's recorded launch mark equals the canonical store copy of its workflow
version and the environment of its live process names that copy, its version declares settled root advance, it has a
registered worktree in the root's inventory, and every live process of the job runs inside that worktree. The job's own
`<folder>-job-<card>-wait` terminal, a child of the settled job running `sleep`, no longer holds the root; a
same-parent `-wait` terminal running other work still does. A Codex job outside L75, a label-only record and a job on
macOS still hold, with the reason `settled root updates are verified only on Linux and Windows in this release` on macOS (owner
decision on card #80, settlement platforms; follow-up card #108); L49 extends settlement to Windows.
The Coordinator starts no fresh job while
it reports an activation hold, an instruction rule that no code enforces. The root update still holds a contract
change against every retained pinned version, a delivery record and a held delivery lock, and a failed fast-forward
resets and restores nothing. The home's root likewise advances past an enrolled project's job settled in that
project's own clone inventory, and holds while the project list or the home cleanup contract changes.

Guard test:

- `ANTI-REGRESSION: a pinned Claude job holds main until it is settled in its own worktree` in `scripts/lib/coordinator.test.mjs`
- `follow-main advances past a settled pinned Claude job` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: a settled job's wait timer does not hold main, but a same-parent -wait terminal running real work does` in `scripts/lib/coordinator.test.mjs`
- `coordinator home: follow-main advances past a settled enrolled-project job on a non-contract change` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: follow-main holds on an enrollment or home coordinator-contract change` in `scripts/lib/coordinator-home-follow.test.mjs`

## L48

PR / Card: #82

On card #82 the owner approved that the Coordinator's `sweep` retires a finished job past a live
terminal whose parent is missing from the native inventory, where before any such orphan on the machine held every
retirement. The orphan is passed over only when it is placed in a local Herdr space, its missing parent is a
well-formed local address that is neither placed in the project's space nor on the job's own parent chain, and no
terminal on its readable chain is placed in the project's space, has a working folder inside the project root or the
job's worktree, or is on the job's own parent chain. Herdr places a terminal independently of its parent, so an
orphan in another space whose removed parent descended from the job is passed over too; that is the accepted limit.
A working folder reached through a symbolic link into the project is compared as spelled, not resolved. A live
descendant of the job, a cyclic or malformed chain, an orphan whose chain holds a non-local terminal and an unplaced
orphan still hold.

Guard test:

- `ANTI-REGRESSION: coordinator sweep retires past a live orphan held only in another local space` in `scripts/lib/coordinator-sweep-orphans.test.mjs`
- `ANTI-REGRESSION: coordinator sweep holds on a live orphan that could still belong to the job` in `scripts/lib/coordinator-sweep-orphans.test.mjs`
- `ANTI-REGRESSION: coordinator home: sweep holds when the job parent has a missing parent` in `scripts/lib/coordinator-sweep-orphans.test.mjs`
- `ANTI-REGRESSION: coordinator sweep skips finished orphan ancestry without admitting live descendants` in `scripts/lib/coordinator-sweep-orphans.test.mjs`

## L49

PR / Card: #107

On card #107 the owner approved that the root update advances past a pinned Claude Code job on Windows
once it is settled under L47's rule, read from one native sample that holds each process handle
and checks its creation time around every read, with each folder compared in its exact resolved spelling. The job's
own `launch-job` launcher may work in its own registered worktree or in its project root, and nowhere else, while its
native image is the configured Node, its native argv equals its record's pinned launch, and its sole child is
`claude.exe`, whose environment names the pin's canonical store copy exactly once. L47's
wait-timer exemption stays Linux-only.

Guard test:

- `ANTI-REGRESSION: on Windows a pinned Claude job holds main until its launcher and Claude child are bound and settled in its own worktree` in `scripts/lib/coordinator.test.mjs`
- `on Windows follow-main advances past a settled pinned Claude job whichever of its launcher or Claude Herdr reports as the foreground` in `scripts/lib/coordinator.test.mjs`
- `Windows observer binds a settling launcher and its Claude child under the handle and creation checks` in `scripts/lib/coordinator.test.mjs`
- `short name: on Windows a settled pinned Claude job reached through its worktree's 8.3 alias advances main and a foreign path holds` in `scripts/lib/coordinator.test.mjs`

## L50

PR / Card: #160

On card #160 the owner approved one Linux exception to L47's rule that every live process
of a settled job runs inside its worktree. On a home's own root update, while the home has no registered job worktree,
a settling job listed by an enrolled project's inventory stays settled past a process of its terminal, other than the
terminal itself, whose working-folder link fails with `EACCES`, as for a non-dumpable compositor, or reads exactly
`/proc/<number>/fdinfo` and fails to resolve with `ENOENT`, the vanished folder Chromium's sandbox chroots into, when
every parent from that process up to and including the job terminal is live and either works inside the job's worktree
or is itself such a process of that terminal, as Chromium's renderers under its sandboxed zygote are. Such a process
may have changed folder after its parent, possibly into the home's own checkout; that is the accepted limit.
The same process with that verified chain in the root's own job, in a project job on that project's own update, or
while the home has a registered job worktree holds the root; one whose chain is not verified, or in a wait timer or a
terminal that is no settling job, leaves the root untouched. Process identity checks are unchanged.

Guard test:

- `ANTI-REGRESSION: a non-dumpable child of the root's own settled job holds main with its PID, stage and errno` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: a home with a registered job worktree holds on an enrolled-project job's non-dumpable child` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: a non-dumpable child whose parent works outside the job's worktree leaves the home unavailable` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: a Chromium sandbox folder whose parent works outside the job's worktree leaves the home unavailable` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: a /proc folder that is not Chromium's sandbox form stays unavailable with its terminal, PID, stage and errno` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: a /proc fdinfo path with a suffix is not Chromium's sandbox form and stays unavailable with its terminal, PID, stage and errno` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: a /proc fdinfo path under another folder is not Chromium's sandbox form and stays unavailable with its terminal, PID, stage and errno` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: a job terminal whose working folder becomes unreadable between samples is refused at working directories, never as a sandbox form` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: an enrolled-project job's child whose working folder fails with another error code stays unavailable with its terminal, PID, stage and errno` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: a sandboxed member whose parent is outside the terminal's observed tree leaves the home unavailable` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: coordinator home: a Chromium renderer under a sandboxed zygote whose parent works outside the job's worktree leaves the home unavailable` in `scripts/lib/coordinator-home-follow.test.mjs`
- `coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a Chromium sandbox child` in `scripts/lib/coordinator-home-follow.test.mjs`
- `coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a non-dumpable child` in `scripts/lib/coordinator-home-follow.test.mjs`
- `coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a Chromium renderer under its sandboxed zygote` in `scripts/lib/coordinator-home-follow.test.mjs`

## L52

PR / Card: #307, PR #336

The Codex hook preflight binds the app-server that reports hooks to the executable a Codex job runs by
evidence a non-dumpable Codex leaves readable, not by the kernel's record of the running file: it starts the pinned
file itself, requires the answering process to have no child processes, its command line to equal the arguments it was
started with and its reported version to equal the pinned release, and requires the file's device and inode to be
unchanged from its selection through the final check before the coordinator asks Herdr to run it. It cannot see a
native file at the pinned path that re-executes a different file in the same process while keeping those arguments and
that version, nor a replacement after that final check and before Herdr's process opens the path. Beside a
version-addressed mise Codex, the preflight also accepts the native `codex` file the system package `openai-codex`
records, read by running `/usr/bin/pacman` with an empty environment against `/var/lib/pacman/` only after that
program, `/etc/pacman.conf` and the local database are found owned by root and writable by no one else, when root owns
that file and every folder above it and none is writable by group or others.

Guard test:

- `307 refuses a launcher wrapper as the native Codex app-server` in `scripts/lib/coordinator-runtime.test.mjs`
- `307 refuses a changed native Codex executable generation` in `scripts/lib/coordinator-runtime.test.mjs`
- `307 admits only a native codex the openai-codex package records and only root can write` in `scripts/lib/coordinator-runtime.test.mjs`

## L53

PR / Card: #307, PR #336

A Codex job's hooks and the coordinator's checks of a Home's stopped Codex job and of a replacement Codex job prove its live
process by evidence a non-dumpable Codex leaves readable, not by the kernel's record of its running file, working
folder and open files; Herdr reports no foreground for such a process. The Herdr terminal's own process must be named
`codex`, lead its terminal's foreground process group, belong to the same user, keep the start time first read and run
exactly the command line its verified launch passed to `/usr/bin/env`; the launch file, an absolute path, must have
changed no later than the millisecond Herdr created the terminal and not at all during the proof, which assumes the
system clock was not stepped backward between the two, so a launch file replaced after a backward clock step passes;
and the process must hold, as `/proc/locks` lists by process and inode, the exclusive `flock` Codex takes on
`thread-writer-locks/<thread>.lock` under the Codex home the launch's `CODEX_HOME` word names, or the selected home for
a launch recorded before that word, for the hook's root thread or the binding's thread, a single-link regular file the
user owns whose change time still equals its birth time; the hook's rollout must stay inside that home throughout. A
stopped Codex job Herdr shows with no foreground is not continued in place. It cannot see a file a process
executes in place of the launch file while keeping its name and command line, a change of the process's working folder
after launch, which rollout file the process writes beyond the path the payload names, a lock on another file system
with the same inode number, a change to the launch file in the millisecond Herdr created the terminal, a rename or link
of the lock file within one file system timestamp tick of its creation, a rename of a folder above the launch file after
Herdr created the terminal, or a moved lock where `statx` is unavailable and Node reports its change time as its birth
time; and, as before, it accepts a forged payload naming another thread of the same Codex process. A stopped Codex job outside a Home is continued, as before, with no process check.

Guard test:

- `307 binds a non-dumpable Codex job by its process, command line, launch file and held thread writer lock` in `scripts/lib/codex-hook-adapters.test.mjs`
- `307 refuses a Codex bind whose process does not hold its thread writer lock, writing no record` in `scripts/lib/codex-hook-adapters.test.mjs`
- `307 refuses a Codex bind whose process is not the launched native Codex file, writing no record` in `scripts/lib/codex-hook-adapters.test.mjs`
- `307 refuses a Codex bind whose rollout leaves its Codex home during the proof, writing no record` in `scripts/lib/codex-hook-adapters.test.mjs`
- `307 refuses a guarded Codex job command without its held thread writer lock` in `scripts/lib/codex-hook-adapters.test.mjs`
- `307 resumes a Codex job whose replacement Herdr shows with no foreground on its proven process` in `scripts/lib/coordinator-runtime.test.mjs`
- `307 continues a stopped Home Codex job only on its proven process` in `scripts/lib/coordinator-home.test.mjs`
- `307 refuses to continue in place a stopped Codex job that Herdr shows with no foreground` in `scripts/lib/coordinator-home.test.mjs`
- `307 refuses to continue a stopped Codex job whose proven process changes before its stop label is cleared` in `scripts/lib/coordinator-home.test.mjs`
- `307 refuses a Codex process proof that returns no re-verifier` in `scripts/lib/coordinator-home.test.mjs`
- `307 keeps a Codex predecessor whose replacement's proven process changes before the predecessor is removed` in `scripts/lib/coordinator-runtime.test.mjs`

## L54

PR / Card: #89

On card #89 the owner approved that the coordinator resumes a Home's stopped version 2 Codex job whose
tab Herdr removed. Where the one `herdr-app ls` read that proves the job's placement lists no tab with its bound tab
ID in its bound project space, a finished job record is placed, where before it had to be listed once in that tab,
provided its `herdr.tab` label names that tab ID, every tab of that space lists its terminals readably and none lists
the job; its replacement launches in a `job <N>` tab that start opens and binds only to it. The same read chooses the
tab: a start that finds the bound tab under another name, or another `job <N>` tab, changes nothing and starts
nothing. It cannot tell a tab Herdr removed from one the owner or another process closed, it reads a label any
process of the owner's account can rewrite, and, as before, it reads only the project space. A live or idle job, a
job whose bound tab is still listed and a version 1 binding keep the exact placement rule.

Guard test:

- `89 resumes a finished Home Codex job whose tab Herdr removed, in the job tab the start opens` in `scripts/lib/coordinator-home.test.mjs`
- `coordinator home: an enrolled Codex resume or continue refuses a moved Home, a foreign pin mark, a restored label naming another valid Home commit, a moved tab, another project or repository before any tab, label, send, kill, tracker or store change` in `scripts/lib/coordinator-home.test.mjs`
- `ANTI-REGRESSION: 89 a Home Codex replacement in a tab its start opened is confirmed only on that tab` in `scripts/lib/coordinator-home.test.mjs`
- `ANTI-REGRESSION: 89 a Home Codex resume that finds its bound tab renamed or another job tab refuses before any claim, store or Herdr change` in `scripts/lib/coordinator-home.test.mjs`

## L60

PR / Card: card 437, PR #444

In a Codex Herdr job a Home launched for an enrolled project, a tool call that Codex reports as
running in a child thread passes the binding guard's launch proof where its session is the bound root thread, proven
as before, its transcript is its own rollout in the Codex home, and the index file in that Codex home, which must
physically lie outside the Home, the job worktree and every clone the project list at the Home's verified workflow
commit names, records exactly one spawn edge from that root thread to the child. The child is strictly narrower than
its root: a failed checkout proof holds it to the restricted floor of L61, with no fallback; it writes no checkout witness; and it
publishes nothing. A grandchild, an ephemeral spawn, a child of any other job and a child whose edge, root thread or
rollout is not proven meet that floor.

Guard test:

- `437 ANTI-REGRESSION: the Herdr binding guard admits only a direct child of a bound Home Codex job proven by its spawn edge, and refuses every other child thread` in `scripts/lib/codex-hook-adapters.test.mjs`
- `437 ANTI-REGRESSION: in an installed Home Codex job a dispatched builder's child Bash runs in its job worktree, while its push and its commit in a sibling workdir or without its spawn edge are refused and it records no checkout witness` in `scripts/lib/workflow-contract.test.mjs`

## L61

PR / Card: #460

On card #460 the owner approved that a Codex caller a home's git guard cannot prove is its job meets
the restricted floor, where before it was refused every shell command. Such a caller is one in a home's Herdr
terminal whose identity cannot be read, a job at a home whose launch proof fails with or without its home launch
mark, or a child thread of such a job that is not a proven direct child of its bound root thread, a grandchild
included.

At the floor a read runs. These stay refused:

- a push;
- a pull request create, ready or merge;
- a board claim other than `--check`;
- a job startup other than `--preflight-only`;
- every branch mutation: commit, checkout, switch, `switch main` included; branch creation, deletion, renaming,
  copying and upstream changes; every merge, fast-forward and abort included; cherry-pick, revert, rebase, am,
  pull, reset, every clean, a dry run included, and `git worktree add`;
- the settings approval, clearing the show-me-first marker, approving deferred findings and turning on Chief
  delegation.

The publish, claim, startup and branch refusals name the failed proof. The owner-only refusals keep their own
reasons. Every rule an ordinary session meets still applies.

A Codex process whose environment carries `FABRAIK_SEAT_ROLE` meets the same floor without its terminal or run
marks being read. The read-only seat launches set that variable after clearing the job terminal's identity.
Setting it only adds refusals.

The residual risk he accepted has three parts:

- The guard reads only Bash calls. A caller at the floor may therefore run other commands the wall refused, such
  as a file write, an issue comment or label other than the marker, a board move or a `git worktree remove`
  without `--force`.
- Any process of his account can launch Codex without the job's identity and without the stamp. The guard then
  judges that process as an ordinary session.
- The seats' boundary remains Codex's read-only sandbox.

Guard test:

- `460 ANTI-REGRESSION: a home Codex caller whose identity proof failed meets the restricted floor: its reads run, and its publish, claim, startup, branch mutations and owner-only commands are refused` in `scripts/lib/unsafe-git.test.mjs`
- `460 ANTI-REGRESSION: in an installed Home Codex job, a stamped read-only seat carrying the job's inherited terminal ID and stale run marks runs a read, while its push, claim, commit and marker clearing are refused` in `scripts/lib/workflow-contract.test.mjs`
- `ANTI-REGRESSION: an enrolled Codex job's guarded Bash admits only its Home job worktree and placement and witnesses product root with Home launch folder` in `scripts/lib/workflow-contract.test.mjs`

## L73

PR / Card: #25

A Home's stopped Codex job pinned to a version that declares `codex-hook-dispatch` resumes or continues after the Home
root advances, where before the Home had to be checked out at that version. Its version must still be on reviewed
`origin/main`, its snapshot is verified on every hook call, and L54's placement rule is unchanged. A pinned Codex job
whose root contracts drifted may also withdraw its queue entry and read its queue status. It cannot submit, reserve,
pass readiness, mark ready, merge or push `main`, and a damaged snapshot stops all of it.

Guard test:

- `ANTI-REGRESSION: 25 a Home Codex job resumes and continues on its recorded version after the Home advances` in `scripts/lib/coordinator-home.test.mjs`
- `ANTI-REGRESSION: 25 the installed merge watch lets a drifted Codex job reach queue withdrawal and nothing else` in `scripts/lib/merge-watch.test.mjs`

## L75

PR / Card: #607

On card #607 the owner approved that the root update of a Home or a project advances past a pinned Linux Codex Herdr job once it is settled, where before any live Codex job held it. Settled means: its launch mark, label and version 2 or 3 binding name one canonical workflow copy, which is intact and declares settled root advance and Codex hook dispatch; a Home-launched job is in its bound tab under its bound repository; its live process is proven; its checkout witness matches its registered worktree; and every live process is inside that worktree, except the Codex process at its launch root and a childless direct child there, with no open file at or below that root or the root being updated, that is exactly Codex's `codex-code-mode-host` or `node_repl`, running a root-owned image no one else can write. No process of the job, wherever it works, may have open a file the update changes in the root being updated. The process, binding, witness, helpers and open files are read again around the process observation, and a Home-launched job's tab after it, followed by one more look at the processes. The settled job's own wait timer is exempt under L47's rule. A shared Codex contract change in the Home, or in the project the job works on, still drains, also where the job's version already equals fetched main. A change of `scripts/gates/stop` holds the root the job was launched at, whose copy its Stop hook runs. Codex on macOS and Windows still holds. Accepted limits: a file that Codex or one of those two helpers opens and closes in its own process between readings is not seen; an open file is compared with the paths the update changes exactly as the system reports it, so one deleted or replaced since it was opened does not hold by itself, while a tracked file missing from the root still holds the update as a dirty checkout; a user-owned helper holds, while the Codex program itself is proven by its launch file and thread lock and not by its owner; `node` engines that `node_repl` leaves running hold; a sandboxed child leaves the update unavailable.

Guard test:

- `ANTI-REGRESSION: 607 coordinator home: a project-only Codex contract change holds that project's root and pauses its fresh starts while a Home-pinned Codex job is retained` in `scripts/lib/coordinator-home-follow.test.mjs`
- `607 follow-main advances past a settled pinned standalone Codex job with its two helpers at the root` in `scripts/lib/coordinator-codex-follow.test.mjs`
- `ANTI-REGRESSION: 607 a pinned Codex job holds main until its version, process, checkout witness and process tree are all proven` in `scripts/lib/coordinator-codex-follow.test.mjs`
- `ANTI-REGRESSION: 607 only an exact, childless, passive Codex helper of the proven process may stay at the root` in `scripts/lib/coordinator-codex-follow.test.mjs`
- `ANTI-REGRESSION: 607 a Codex proof or helper that changes during the observation leaves main untouched` in `scripts/lib/coordinator-codex-follow.test.mjs`
- `607 the Linux process reader reports the owner, mode and open files of a running process` in `scripts/lib/coordinator-codex-follow.test.mjs`
- `ANTI-REGRESSION: 607 a Codex contract change from local main holds a standalone Codex pin that already equals fetched main` in `scripts/lib/coordinator-codex-follow.test.mjs`
- `ANTI-REGRESSION: 607 a changed product gate holds the root its settled Codex job was launched at` in `scripts/lib/coordinator-codex-follow.test.mjs`
- `ANTI-REGRESSION: 607 a settled Codex job's process with a file open that the update changes holds main` in `scripts/lib/coordinator-codex-follow.test.mjs`
- `ANTI-REGRESSION: 607 coordinator home: the Home and project roots advance past a settled Home-launched Codex job and hold on an unproven one` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: 607 coordinator home: a Codex helper with a file open in the project root holds that project's root update` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: 607 coordinator home: a Codex job moved to another tab during the observation leaves main untouched` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: 607 coordinator home: a changed root file opened while a Codex job's tab is looked up holds main` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: a settled job's wait timer does not hold main, but a same-parent -wait terminal running real work does` in `scripts/lib/coordinator.test.mjs`

## L87

PR / Card: #776

On card #776 the owner approved that an automatic round advances `main` past an incoming commit whose only settings
difference is `defaultJobRuntime`, set, changed or cleared, where before any change of `.agents/factory-settings.json`
held it. This applies to a project's range and to its Home's. Each commit is judged against its first parent, and its
limits are:

- The settings file is the commit's only changed path. It exists on both sides with the same regular file mode, and
  both sides pass the strict settings reader.
- Every other parsed value is equal. A companion key still holds, even one written at its default value.
- The `src/` form of the settings file still holds.
- Any other held commit in the range still holds.

Guard test:

- `ANTI-REGRESSION: 776 an automatic round advances past a commit that changes only defaultJobRuntime, and holds on any companion change` in `scripts/lib/coordinator-start.test.mjs`
- `ANTI-REGRESSION: 776 one monitor registration survives the handoff after a settings-only advance and launches the next job on the configured runtime` in `scripts/lib/coordinator-forward.test.mjs`

## L88

PR / Card: #817

On card #817 the owner approved that a worker's Home may stand for a reviewed commit it is not at, and that a worker's job holds the Home's own update only for a contract or project-list change. Before, `check-worker`, preparation, the claim and retirement each needed the worker's Home on `main` at the exact reviewed commit, preparation needed the `main` of the Home and of the project clone to equal their fetched `origin/main`, and any worker job record or unknown worker held every Home update.

A worker's Home is accepted for a reviewed commit only where it is its own checkout on `main`, that commit and the Home's `HEAD` are both on its fetched `origin/main`, it has no change, no index flag that could hide one and no submodule, and the two commits match in `scripts`, `.claude/settings.json`, `.claude/settings.local.json`, `.claude/hooks`, `.claude/agents`, `.codex/hooks.json`, `.codex/hooks`, `.codex/config.toml`, `.codex/rules`, `.codex/agents`, `.agents/plugins`, `.githooks`, `.agents/home-projects.json`, `.agents/factory-settings.json`, and the `.gitignore` and `.gitattributes` at the root and in `.claude`, `.codex` and `.agents`. Each of these must be a regular file, and `.claude/settings.json` a JSON object. Every compared file of both commits is read and checked against its object ID. The only tolerated difference is a Codex seat's `model` and `model_reasoning_effort`: in the settings file, which is compared as parsed values with those keys and any holder left empty removed, and in the seat's file under `.codex/agents`, only on a line before `developer_instructions` in the plain form a save writes. Anything that cannot be read or verified refuses. The lead's own fetched `origin/main` must hold the worker's `HEAD` at check, preparation and retirement. The launch records the `HEAD` preparation confirmed, and the claim needs the Home at exactly that commit and equivalent to the launch commit. The sweep takes the launch commit from the job's record only where it is on reviewed `main` and declares worker jobs, confirms the worker's `HEAD`, and retirement needs the Home at exactly that `HEAD`.

Preparation fetches `main` into the worker's Home from the lead's own `origin`, and into the project clone from the clone's `origin`, which must be the listed repository, each a GitHub address over HTTPS or SSH, after the clone has passed its preflight. It moves no branch. The Home is judged after that fetch, and preparation takes its workflow code only from the reviewed commit. The network fetch runs in an empty Git folder of its own, so it reads no configuration of the repository it fills, and no Git run of the fetch runs a hook at any level. Transport comes from the Git configuration of the worker account and of its whole machine: a sign-in helper, proxy, SSH command, address rewrite or other transport program named in either runs as configured, even where it is a file inside the Home that nobody reviewed, as [R2](../../docs/THREAT-MODEL.md#r2-the-programs-installed-on-the-owners-machines) accepts. A repository whose storage has a symbolic link at `.git/packed-refs` or at or below `.git/objects`, `.git/refs` or `.git/logs`, an alternates file or an `extensions.refStorage` setting is refused. Nothing is claimed about the file system beneath those paths.

The Home's `follow-main` reads the workers only where the incoming commits change a shared workflow contract, `scripts/lib/herdr-cleanup.mjs` or a coordinated project's entry in the project list. Then an unknown worker holds, and so does a job of an affected project: every coordinated project for a contract change, only the changed entries for a list change alone. A project's `follow-main --project` is unchanged.

Every path outside the compared list may differ between the worker's Home and the reviewed commit, including `.agents/factory-manifest.json`, `.agents/lane-policy.json`, `package.json`, `package-lock.json`, `.github`, `.agents/herdr`, skills, instructions, documents, wiki, sources and any file a Home adds itself. The equivalence rule is transitional: the Lock Home bundle slice retires it.

Guard test:

- `ANTI-REGRESSION: 817 worker Home: a wiki commit or a Codex seat save, ahead or behind, is equivalent` in `scripts/lib/coordinator-home-enrollment.test.mjs`
- `ANTI-REGRESSION: 817 worker Home: a hook, permission, script, project-list, other setting, hidden edit or unpushed commit is refused with its own code` in `scripts/lib/coordinator-home-enrollment.test.mjs`
- `ANTI-REGRESSION: 817 check-worker: an equivalent worker Home is ready once the lead has its commit, and nothing on the worker is fetched or written` in `scripts/lib/coordinator-home-enrollment.test.mjs`
- `ANTI-REGRESSION: 817 prepare-worker: a Home and a clone behind their remotes are fetched and ready with the clone's fresh main, and a Home the lead has not fetched is refused` in `scripts/lib/coordinator-home-enrollment.test.mjs`
- `ANTI-REGRESSION: 817 prepare-worker: a failed Home or clone fetch is refused with its own code and prints none of Git's text` in `scripts/lib/coordinator-home-enrollment.test.mjs`
- `ANTI-REGRESSION: 817 prepare-worker: the fetches use no address, program, hook or storage the Home or the clone redirects, and move no branch, tag or file` in `scripts/lib/coordinator-home-enrollment.test.mjs`
- `ANTI-REGRESSION: 817 placed start: the launch carries the worker HEAD preparation confirmed beside its own workflow commit` in `scripts/lib/coordinator-home.test.mjs`
- `ANTI-REGRESSION: 817 board-claim: a marked claim from the confirmed equivalent Home claims, and from a moved or differing one writes nothing` in `scripts/lib/board-claim.test.mjs`
- `ANTI-REGRESSION: 817 a worker job prepared, claimed and launched across a wiki commit or a Codex seat save retires, with the worker ahead or behind` in `scripts/lib/coordinator-home-enrollment.test.mjs`
- `ANTI-REGRESSION: 817 worker retirement refuses a launch label that is missing, malformed or not on reviewed main, and sends no retirement to the worker` in `scripts/lib/coordinator-home-enrollment.test.mjs`
- `ANTI-REGRESSION: 817 worker retirement holds on a worker Home whose hook differs or whose HEAD the lead does not hold, removes nothing, and retires once it is sound again` in `scripts/lib/coordinator-home-enrollment.test.mjs`
- `ANTI-REGRESSION: 817 coordinator home: follow-main passes a worker job and an unknown worker when no contract or project list changes, and a list change passes a job of an unaffected project` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: 609 coordinator home: follow-main holds a contract or list change on any worker job record and on an unknown worker` in `scripts/lib/coordinator-home-follow.test.mjs`
- `ANTI-REGRESSION: 676 prepare-worker: each refusal the Coordinator makes itself has its own code and reaches no worker` in `scripts/lib/coordinator-home-enrollment.test.mjs`
