# Herdr stopped job

The [Herdr coordinator](herdr-lead.md#coordinator) reads this file whole at its
start and at every wake. Follow **Moments to read the board** there for when to inspect and when to continue a job.
A held closed card is handled by [the verified wake sweep](herdr-lead.md#a-merged-job). A stopped label or a
screen line alone supplies no authority to retire a terminal.

- **Unfinished jobs.** `node scripts/coordinator.mjs unfinished --login <login>` prints one `#<N> <verdict>: <detail>`
  line per job the project left unfinished, the verdict being the first that holds: `running` (a live terminal running a
  program, not labelled stopped), `held` (the card is closed, with its sweep class in the detail, is a proposal,
  carries a `Needs owner:` comment or sits in a column other than In progress, In review or Ready), `stopped` (a live terminal labelled `fabraik.stopped=<kind>` whose
  card is not held), `elsewhere` (a draft only, claimed elsewhere or unclaimed), else `continue`. It exits 1 with
  `Unfinished jobs unknown: <cause>` when any read fails, and the coordinator treats that as unknown, never as no
  jobs.
- **A stopped job.** A `continue` or `stopped` verdict, or a `running` one whose `hc get` status is `error` or `done`
  (Herdr also wakes the coordinator on `error`), is eligibility for inspection, never a start; a `running` job whose
  status is `working` or `blocked` is left alone, except under [A quiet working job](#a-quiet-working-job). Before any
  send or start, read `hc get <address> --json` for its state, foreground, `status.state` and `status.msg`, then
  `hc read <address> --lines 40` and the job's
  worklog under its worktree's `.claude/worklog/job_<N>*`, or for a Home job under
  `<home>/.claude/worklog/<name>/job_<N>*`, for the slice in hand. A job with no terminal is read from its worklog only and sorted as no session. A failed `hc`
  read is unknown: nothing is killed, removed, labelled or started on it. It sorts by what the status message, screen
  and worklog show, and writes the kind on a live terminal with `hc label <address> fabraik.stopped=<kind>`, so the
  job frees its running place:

  | Shows | Kind | Does |
  |---|---|---|
  | `Continuing automatically at`, `Continuing shortly` | none | Claude Code waits itself; nothing |
  | A usage limit not continuing: `Press enter to continue`, `Automatic continue stopped`, a usage-limit menu, a resumed session at a limit | `limit` | Alarm to the reset the screen names (now if past), then continue |
  | `quota exhausted ... resets HH:MM` from the tracker tools | `tracker` | Alarm to that time, then continue |
  | Overload, 5xx, timeout, connection | `overload` | Claude Code already retried. Alarm 5, then 10, 20, 40 minutes on each further stop of that kind in a row, then every 40 minutes for as long as it lasts; continue after each. On reaching 40 it tells the owner once that it is still waiting |
  | `Not logged in`, `Invalid API key`, `401`, `OAuth token`, `Credit balance`, `spend limit`, `organization has been disabled`, `Prompt is too long`, `Request too large`, `Context limit reached`, a missing model | `report` | One plain message to the owner naming the job, the text and what he can do; never retried, never asked as a question |
  | A way forward beyond the card | `question` | Routed to the job as **A job that needs the owner** says |
  | A turn ended `done` with the worklog showing slice work still to do, and no failure text | none | Continue once; if it stops `done` again at the same point, unknown |
  | A `continue` verdict whose live job terminal holds only its kept shell, by the test `start` uses in [herdr-stale-claim.md](herdr-stale-claim.md), or a job with no terminal, with the worklog showing work still to do | none | Run `start <N> --login <login>` for the eligible card. With a retained terminal record it recovers the job's session as below; with none, it opens a fresh session. |
  | Anything else or unreadable | unknown | Report what it shows; change nothing |

  Continue with `start <N> --login <login>`. For a `stopped` verdict with a free running place, it clears the label
  and sends `Carry on with card #<N>.` into that terminal. A failed send exits 1 and the job counts again.
  `start` refuses a held stopped job. For a `continue` verdict with a retained record whose runtime exited, `start`
  recovers the recorded session even if the coordinator changed.

  - **Claude Code.** `start` prints `Card <N>'s job session <name> is resuming session <id> in tab job <N>, not yet
    confirmed: hc get <address> --json shows it.` Confirm that `hc get` shows a live `claude` foreground.
  - **Codex.** `start` requires the retained terminal's original verified binding and resumes its exact thread using
    `codex resume <thread>` with the job's launch options. Missing or invalid binding refuses recovery before
    launching. After it verifies a live `codex` foreground and the replacement's own binding to that same thread,
    it removes the predecessor record and prints `Card <N>'s Codex job resumed its bound thread <thread> at <address>.`
    If replacement verification fails, it reports the cause and keeps the previous record.

  Keep one alarm for the earliest pending wait. Its exit note wakes the coordinator to continue. Inside the card,
  act and report what stopped and what was done in one plain message to the owner.

## A quiet working job

A `quiet for 45 minutes while working` notice means the job may be hung. It is a cue to inspect, never proof, and can
arrive late, so judge the job as it is now. Read `hc get <address> --json`; if the job has left `working`, the notice is
stale and needs nothing more. Where `waiting-menu` shows that an ask waits, follow **A job that needs the owner** in
[herdr-lead.md](herdr-lead.md#coordinator) instead. Otherwise read `hc read <address> --lines 40`, the job's worklog and
the processes running under the terminal's `pid`, with their age and processor time, twice about a minute apart.

| Shows | Does |
|---|---|
| The screen or worklog advances, or a named long step is still within its expected time | Healthy. Tell the owner in one line which step is running and for how long. |
| The screen and worklog stay still past the step's expected time, or a child process waits on something that cannot arrive | A hang. Tell the owner in one plain message the card, its last visible progress, the step or command it is stuck on, the evidence and the recommended next step. |
| A read fails, or the evidence settles neither | Unknown. Report what was read and what could not be. |

Rising processor time alone proves neither, since a process stuck in a loop uses it too.

Inspection changes nothing: it stops, labels and restarts neither the job nor a child process. The watcher sends no
second notice for the same quiet period, so inspect a job still quiet again on each later wake, and report it again
only when the finding changes.

## Verified coordinator wake retirement

The verified wake's sweep owns retirement. GitHub remains authoritative for the closed issue, exact delivery
and published receipts. The guarded worktree entry witnesses the exact native generation and original checkout.
Before effects, the sweep saves a checkpoint with that association, the original commits and local target
identities. The checkpoint copies no receipt. If startup or one-card closeout already removed a verified
local target, the wake uses the saved original commits to rederive the same delivery, verifies surviving
targets by identity and proves the others absent. It holds a legacy stopped record that lacks the original
witness.

The sweep verifies the exact native generation and unique pane. It reads the final report with
`hc read <address> --lines 40` for a live job before stopping it. Give the report once. For a live runtime,
the sweep requires fresh matching foreground and raw `hc get` status with the matching runtime in
`status.app` and `idle` or `done` in `status.state`. For a Codex job of a verified merged pull request that Herdr
shows with no foreground, the process proof against the job's binding thread and Codex home stands in for the
foreground, and the sweep checks that proof again immediately before the stop. A verified restored shell must match
the saved job and pane, have matching terminal and foreground process IDs and run no command or script. In both
cases live descendants hold. After `hc kill <address>`, a fresh exact read must confirm that the same generation is
`finished` before local cleanup in that wake.

After fresh delivery and verified local absence, the sweep closes only the saved pane using
`herdr-app do pane.close`, with another verified tab in the space. Herdr closes the containing tab when it
holds only that native pane. Report any retained content if the tab remains. The sweep rereads both complete
app and terminal inventories, including after an error. If the pane is absent and the same finished terminal
record survives, it freshly verifies that exact record before removing it and checks both inventories again.
The repository lock spans these checks and effects. Only verified local and native absence clears the
checkpoint and witness.
