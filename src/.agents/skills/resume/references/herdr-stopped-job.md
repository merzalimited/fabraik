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
  jobs. For a project placed on a worker it also prints that project's live jobs there, each as `<worker>/tN`, and exits
  1 the same way while that worker cannot be read. Never label, kill, remove, send to or continue a `<worker>/tN`
  terminal under this file, or run `start` for its card: report it as **Placement** in [herdr-home.md](herdr-home.md)
  says.
- **A stopped job.** A `continue` or `stopped` verdict, or a `running` one whose `hc get` status is `error` or `done`
  (Herdr also wakes the coordinator on `error`), is eligibility for inspection, never a start; a `running` job whose
  status is `working` or `blocked` is left alone, except under [A quiet working job](#a-quiet-working-job). A `held`
  job with a live terminal whose status is `done` is eligible too, only to check it for
  [a chat-only ask](#a-chat-only-ask) or a parked card: it gets no start or continue, and no label except `parked`. Where
  the table below gives it `parked`, write that label. Clear it with `hc label <address> fabraik.stopped=` once its card
  closes; `start` clears it when the card returns to Ready. Before any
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
  | A chat-only ask, a way forward beyond the card included | `question` | Redirected as [A chat-only ask](#a-chat-only-ask) says |
  | A `done` job that shows no chat-only ask, whose card is open in `Backlog` and whose pull request is not merged | `parked` | It gets no start or continue; its card in the owner's Inbox says it parked |
  | A turn ended `done` with the worklog showing slice work still to do, and no failure text | none | For a job a home started, whose record carries `fabraik.repository`, read when its pull request merged, if it did. If that is later than both the terminal's `created_ms` and its `fabraik.continued` label (ignore an absent label), or a read fails, leave the job as it is and report it. Otherwise, and for any other job, continue once; if it stops `done` again at the same point, unknown |
  | A `continue` verdict whose live job terminal holds only its kept shell, by the test `start` uses in [herdr-stale-claim.md](herdr-stale-claim.md), or a job with no terminal, with the worklog showing work still to do | none | Run `start <N> --login <login>` for the eligible card. With a retained terminal record it recovers the job's session as below; with none, it opens a fresh session. |
  | Anything else or unreadable | `unknown` | Report what it shows once; change nothing but the label, and never continue it. Inspect it again at each wake and write the new kind when it shows one |

  `unknown`, `report` and `parked` show the job in the owner's Inbox until it works again, its label is cleared or its
  terminal is retired, so none of them needs a question from the Coordinator. [A quiet working job](#a-quiet-working-job)
  keeps its own questions. A failed `hc` read still labels nothing.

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

## A chat-only ask

A chat-only ask is closing text, from a live job whose status is `done`, that asks the owner a question, proposes a
follow-up after parking or closeout, or requests a manual action. A closing report, `Card <N> merged.` and a job saying
it waits for the Coordinator are no ask. At step 1 of **Moments to read the board**, check every live `done` job in the
scoped job inventories for one, including a job `unfinished` does not list because closeout already removed its branch
and worktree.

The Coordinator reads the job as **A job that needs the owner** in [herdr-lead.md](herdr-lead.md#coordinator) says.
It redirects only a live job whose screen shows no prompt and whose `waiting-menu` exits 1 ending `the relay allows typing into the job`:
`hc send <address> "Ask the owner directly through your native question tool, then wait for his answer: <question>."`
Any other result follows that procedure.

Do this before any sweep, which can retire a closed card's `done` job. Where that job has such an ask, redirected
or not, also tell the owner the card and the whole question in the Coordinator's chat, and act on his answer there if
the sweep has retired the job.

Worked examples, one per runtime:

- **Claude Code.** Card 12's job messages `Blue or green palette? I recommend blue.` `waiting-menu` shows no ask
  waits and none is in flight, so the Coordinator sends the redirect. The
  Coordinator reports it in chat and relays the owner's `blue` to that `askId` with `answer-menu`.
- **Codex.** The Coordinator redirects card 14's decision, but the job has already asked in `request_user_input`
  when the redirect arrives. The job keeps that one menu, the Coordinator reports it in chat, and the owner's Inbox
  pick returns to it.

## A quiet working job

A `quiet for 45 minutes while working` notice means the job may be hung. It is a cue to inspect, never proof, and can
arrive late, so judge the job as it is now. Read `hc get <address> --json`; if the job has left `working`, the notice is
stale and needs nothing more. Where `waiting-menu` shows that an ask waits, follow **A job that needs the owner** in
[herdr-lead.md](herdr-lead.md#coordinator) instead. Otherwise read `hc read <address> --lines 40`, the job's worklog and
the processes running under the terminal's `pid`, with their age and processor time, twice about a minute apart.

Each sample covers the terminal's own process and every process under it. A process is `the job's runtime` only where
its command runs the job's runtime program, the terminal's own process included where `hc get` shows no foreground;
every other process is `a child command`. Take the first row that holds:

| Shows | Does |
|---|---|
| A read fails | Unknown. Ask the owner, as below. |
| In both samples a process waits on something verified unable to arrive, even within its step's expected time, or the screen and worklog stay still past the step's expected time | A hang. Ask the owner, as below. |
| The screen or worklog advances | Healthy. Tell the owner in one line which step is running and for how long. |
| A named step is still within its expected time | Healthy. Tell the owner so in one line, and where that step's deadline is the earliest pending wait, set the one alarm above for it; at its note, inspect again if the job is still quiet. |
| Anything else | Unknown. Ask the owner, as below. |

Rising processor time alone proves neither, since a process stuck in a loop uses it too.

**Asking the owner.** Just before asking, read `hc get <address> --json`, `hc read <address> --lines 40` and
`waiting-menu` for the job's address, as **A job that needs the owner** in [herdr-lead.md](herdr-lead.md#coordinator)
gives it. Where the job has left `working`, the screen shows a native prompt or `waiting-menu` prints an ask, follow
that procedure instead and ask nothing here. Read the job's worklog again too, and sort the job again by the table
with these reads; where its first row that holds is healthy, nothing is asked. The relay is clear only where
`waiting-menu` exits 1 ending
`the relay allows typing into the job` and `ls` of the Herdr home it reads, run the same way, lists that home's
contents. A clear relay with the hang still shown asks about a hang. Any other result, such as an unreadable or
unlisted store, more than one waiting ask or an answer in flight, asks about an unknown state.

Ask with the Coordinator's own native question tool, as [Owner questions](herdr-job.md#owner-questions) says. A stuck
job cannot ask, so the decision is the Coordinator's, and the question reaches the Inbox under **Coordinator**.
Identify the job by its verified card number, repository and terminal address. Name the still process only as
`the job's runtime` or `a child command`, with its number and age, and only where the samples observed them. State
progress only for a source read successfully and unchanged in both samples and again before asking, as
`no screen change for <minutes> minutes` or `no worklog change for <minutes> minutes`, and a failed read only by the
command that failed. Quote no card title,
process name, screen text or worklog text, since the native-question hook keeps a question holding credential-shaped
text out of the Inbox without refusing it. For a hang, offer `I will stop it in the job's tab` and `Leave it running`.
For an unknown state, offer `I will look in the original tab (Recommended)` and `Leave it`.

Inspection changes nothing, and neither does the owner's pick: the Coordinator stops, labels and restarts neither the
job nor a child process, and ending a process is the owner's own act in the job's tab. The watcher sends no second
notice for the same quiet period, so inspect a job still quiet again on each later wake, and ask again only when the
finding changes.

## Verified coordinator wake retirement

The verified wake's sweep owns retirement. GitHub remains authoritative for the closed issue, exact delivery
and published receipts. On Linux, a coordinated job's startup records a witness of the exact native generation and
original checkout once it has created and verified the worktree, before it restores files or installs dependencies. The
job's required guarded worktree HEAD check confirms that witness or records it if startup did not. Recover in the
retained worktree after a later startup failure. Recreating it in the same terminal conflicts with the original
witness.

For a local Linux Claude Code job, failure to record the witness at registration leaves startup's result unchanged.
The job sees `checkout witness not recorded` with a fixed cause. Startup tries once to send that cause with the card and,
under a Home, the project to the sole receptive local Coordinator, without force. If it cannot confirm delivery, it tells
the job locally. Success is silent.

A restart with a retained worktree can skip registration. On re-entry the main Claude Code session must make the
[guarded HEAD read](herdr-job.md#claude-code-herdr-jobs) for the new terminal generation. The hook reports a witness
failure to the job alone in standard error and tool context. The resumed job relays only the fixed cause to its
Coordinator once, without raw errors, repeat alerts or an owner decision.

The sweep names the unmet condition, distinguishing a missing witness for this terminal generation from an
unreadable or malformed record, a mismatched origin or generation, or an invalid checkout or Git administration
directory identity. Absence alone does not explain what happened at registration.

Before effects, the sweep saves a checkpoint linking the generation to the checkout, with the original commits and local target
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

The sweep never closes, stops or removes a [live proof](../../closeout/references/deferred-cleanup.md#live-proofs).
Before the stop and again before native retirement, it lists the terminals labelled with the job's worktree path. One
that has not finished, or an incomplete listing, holds the job. Where it found finished ones, it lists them again once
the job's own record is gone. After it retires the job, it prints one `kept` line for each finished proof record that
still has the label and each space still open at that path. Pass each line on to the owner once, with the
`hc rm` command a record's line gives, and leave the record or space to him.

After fresh delivery and verified local absence, the sweep closes only the saved pane using
`herdr-app do pane.close`, with another verified tab in the space. Herdr closes the containing tab when it
holds only that native pane. Report any retained content if the tab remains. The sweep rereads both complete
app and terminal inventories, including after an error. If the pane is absent and the same finished terminal
record survives, it freshly verifies that exact record before removing it and checks both inventories again.
The repository lock spans these checks and effects. Only verified local and native absence clears the
checkpoint and witness.

### Owner-approved manual cleanup

If the sweep holds a finished job for a missing witness, verify that the card is closed, the pull request merged,
the worktree HEAD equals the merged pull request's head, the tree is clean, the remote branch is gone and the job
terminal is `finished`. If any check is unproven, leave the job in place. Otherwise ask the owner to approve the
exact worktree, branch and job tab to retire. Wait for that approval before any manual cleanup.
