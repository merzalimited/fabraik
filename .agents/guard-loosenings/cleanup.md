# Guard loosenings: Closeout cleanup and update removal

The exact boundaries of the approved guard loosenings in this subsystem, indexed in
[the ledger](../GUARD-LOOSENINGS.md). Each boundary is the owner's approval as written and grants only what it states.

## L24

PR / Card: #1182

On card #1182 the owner approved removing only the exact stock workflow guide row from
`docs/README.md` when a verified update retires the guides. An edited or ambiguous candidate stops before writes;
other customer content remains outside that allowance.

Guard test:

- `update refuses unsafe workflow guide removal without writing` in `scripts/lib/fabraik-installation.test.mjs`

## L35

PR / Card: #946

On card #946 the owner approved that the closeout helper removes a merged job's worktree with a forced
`git worktree remove --force`, which the git guard refuses when run directly (`src/scripts/lib/unsafe-git.mjs`), so
that the job's untracked, ignored and uncommitted tracked files no longer retain it. The helper derives merged proof from the closed issue, the clone's origin and fetched
main. It requires one verified merged pull request whose delivered head matches the original targets, or a proved direct push
closing the card. It checks published receipts before removing the worktree. A forced removal requires a readable
Linux mount table, no live holder, no mount, no other registered worktree at or below the target and no unsafe
ignored link. It rechecks the exact target and HEAD before removal. Unavailable or changed proof keeps the
targets. Where Herdr proof applies, see [the verified wake](../../src/.agents/skills/resume/references/herdr-lead.md#a-merged-job)
for the shared checkpoint and the additional requirements on native retirement.
This approval covers only the exact worktree removal described here.

Guard test:

- `ANTI-REGRESSION: without merged proof an untracked file still retains the worktree` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: merged PR cleanup rejects invalid proof` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: with merged proof a tracked change or index flag no longer retains the worktree; a mount under it still does` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: with merged proof an unsafe ignored link still retains the worktree` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: with merged proof an unreadable mount table still retains the worktree` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: with merged proof another registered worktree at or below the job worktree retains it` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: with merged proof a platform with no mount table still retains an untracked entry` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: direct-route proof with the card still open retains an untracked entry` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: sweep: a squash-merged job whose card is closed is removed with its branch, with no pull request named` in `scripts/lib/closeout-cleanup.test.mjs` (pins the derived route)
- `ANTI-REGRESSION: sweep: two merged pull requests, a cross-repository one, or one whose link names another repository class the job unknown and keep everything` in `scripts/lib/closeout-cleanup.test.mjs` (pins the derived route)
- `ANTI-REGRESSION: sweep: a worktree or branch that changed after the inventory keeps every target, its containers and run folders untouched` in `scripts/lib/closeout-cleanup.test.mjs` (pins the derived route)
- `ANTI-REGRESSION: sweep: a merged pull request whose body has no run-log receipt outside comments and fences keeps the worktree` in `scripts/lib/closeout-cleanup.test.mjs` (pins the derived route)
- `ANTI-REGRESSION: sweep: a direct push whose message has a Pushed checks line but no run-log receipt keeps the worktree` in `scripts/lib/closeout-cleanup.test.mjs` (pins the derived route)
- `ANTI-REGRESSION: sweep: a merged job nobody closed out is gone after one --sweep through real git` in `scripts/lib/closeout-cleanup.test.mjs` (pins the derived route)

## L40

PR / Card: #1286

On card #1286 the owner approved ordinary worktree removal with ignored real entries on Linux
for an exact closed job whose worktree and branch commits are in fetched main. The helper uses
`git worktree remove` without `--force`. It still retains untracked entries, tracked changes, hidden index
flags, unsafe ignored links, live holders and worktrees with mounts or an unreadable mount table. The
ordinary removal of ignored entries requires that mount-table proof.

Guard test:

- `ANTI-REGRESSION: a closed card with no commits of its own keeps its worktree for an untracked file, a tracked change or a hidden index flag` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: sweep: a closed card with no commits of its own and only ignored entries is removed without --force` in `scripts/lib/closeout-cleanup.test.mjs`

## L41

PR / Card: #1286

On card #1286 the owner approved the sweep removing an orphan direct child of Codex's
verified worktree root when it holds only the empty Codex marker and both are unchanged for an hour.
The helper checks live use, Docker, registration and the exact folder and marker identities before removal.
It restores the marker if removal fails after removing the marker.

Guard test:

- `ANTI-REGRESSION: sweep: an orphan Codex outer folder holding only its marker is removed with no flag once settled, a younger one is held, and a failed folder removal restores its marker` in `scripts/lib/closeout-cleanup.test.mjs`

## L42

PR / Card: #1286

On card #1286 the owner approved the unprompted Linux sweep ending a finished job's own
recorded merge watch and forwarding processes and its delivery hold, and deleting its recorded forwarding
webhook. A target must be in the job's deepest registered worktree and match the watch record's process ID
and start time or the exact delivery-hold command. The sweep rechecks the job and the process identity before
signalling. It verifies the original forwarding route after ending a process the watch record
names or confirming that the original watcher exited during the fresh delivery lookup. It sends no signal
when it observes that exit. An unchanged record can authorize deletion of its recorded `cli` hook.
A missing record permits only verification that the hook is gone.
A failed clear keeps the worktree. Unproved processes, records and hooks are held.

Guard test:

- `ANTI-REGRESSION: sweep: a merged job's leftover webhook forward and its repository hook are gone after the sweep, and its worktree with them` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: sweep: only a finished job's recorded watch and forward and its delivery hold are signalled, never an open or nested job's, a look-alike, a replaced pid or a job that changed` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: sweep: a stale watch record or a recorded forward no finished job owns is reported with exit 4 and nothing is signalled or deleted` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: sweep: a watch record that changed or whose hook deletion failed is kept with the job's worktree, and the next sweep reports it without deleting` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: sweep verifies the original watch after an unsignalled exit` in `scripts/lib/closeout-cleanup.test.mjs`

## L43

PR / Card: #1286

On card #1286 the owner approved `--sweep` at a home removing a finished job's named entries
in the system temporary folder and its registered worktrees there. An entry must be a direct child owned by
the current user and attributable to one card of one known repository. The sweep keeps ambiguous and replaced
entries, worktrees claimed by two cards, and targets with unverified delivery records, live use, mounts or
nested Git checkouts. It checks the current contents immediately before removal, without following links.
Worktrees also need their HEAD in fetched main or at the verified merged head, and take ordinary removal.
Outside a home the temporary targets stay in place, and on Windows the sweep removes nothing there.

Guard test:

- `ANTI-REGRESSION: sweep: a finished job's named folder and its registered worktree in the temporary folder are removed, and so is a closed card's folder whose job is already gone` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: sweep: an open card's folder, another job's folder and a worktree with untracked changes or commits outside main in the temporary folder are kept and reported` in `scripts/lib/closeout-cleanup.test.mjs`
- `ANTI-REGRESSION: sweep: a temporary entry of another repository, another user, a link, an ambiguous name, a git repository or a non-job worktree is never removed, and on win32 nothing there is` in `scripts/lib/closeout-cleanup.test.mjs`

## L79

PR / Card: #514

On Linux, the startup command that has just created and verified the bound card's checkout may record that checkout's witness for the proven live job generation, without proof that its caller is the root session rather than a child of it. A process that does not descend from that job's authenticated process, a Codex process that does not hold the bound thread's writer lock, a finished terminal, another session, card or terminal generation, a checkout replaced after that verification, and a held cleanup lock still record nothing. The hooks still refuse a child's payload.

Guard test:

- `ANTI-REGRESSION: 514 startup records no witness for an unproved job or a replaced checkout and prints only a fixed cause` in `scripts/lib/workflow-contract.test.mjs`
