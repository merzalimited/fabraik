# A project the home coordinates

This file is part of the `resume` skill. The [Herdr coordinator](herdr-lead.md#coordinator) of a home reads it whole when
its `home-projects.json` marks a project `"coordinated": true`; its bold section names are sections of
[herdr-lead.md](herdr-lead.md).

One coordinator per machine, run from the home, starts, lists, forwards for and follows every project that the
home's `home-projects.json` marks `"coordinated": true`; a project runs no coordinator of its own, and no
coordinator relays to another. The home reads a project's board as data, from its entry, and never runs a board
script of the project's. The route table gives each command's working directory. On `coordinator.mjs`,
`--project <name>` stands straight after the subcommand and names the entry. The table's coordinator commands
refuse an unknown name, an entry without `"coordinated": true` or a clone whose origin differs from the listed
`repository`. They report the cause before any Herdr call.

Run `node scripts/coordinator.mjs check-enrollment --project <name>` from the home root for the listed project.
Its "Repository ID" check compares the entry's `repositoryId` with the ID GitHub gives the clone's origin, and a failed
one prints the ID to record. Record it as `repositoryId`, with the clone at `<home>/projects/<name>`, in the reviewed
project-list change. A project declares its kinds in a `card-kinds.json` file in its `.agents` folder, and the home reads that file from the clone's fetched
`origin/main`. Its "Card kinds" check passes when the kinds in force are valid, fails naming the cause, and warns where the entry's
`cardKinds` is ignored and should be removed. Only where fetched main holds no such file does the entry need
`cardKinds`, the fallback: copy `labels`, plus `types` for an organisation project that uses native issue types, from
the project's own `scripts/lib/board-config.mjs` on its `main`. A card is an
epic by its native type or its epic label. A cutover to native types is one project pull request; afterwards refresh the
clone's `origin/main` and pass `check-enrollment` before relying on native-only epics or removing legacy epic labels.
Once the entry is coordinated, the home tells the project's epics by those kinds in the startable Ready list, which `cards --project` prints and `start --project` checks, and in `board.mjs --project` listings, `--closeout` scans and intakes. While a coordinated project declares no valid card kinds, those commands refuse, naming the cause; resuming an unfinished job, `board.mjs --project --waits` and the Queue panel are unaffected, and a listed project that is not coordinated is still read with the home's own kinds. Resolve each failed prerequisite before marking that one project `"coordinated": true` in the
same change. Resolve any Coordinator or retained Codex job warnings before launching the project's jobs
from Home.

After marking a project, rerun the Herdr add-on's setup at the home root, which disables that project's own
startup unit on Linux or deletes its Run value on Windows. A project with no Herdr space gets one with
`herdr-app do space.new --name <folder name> --folder <clone path>`, and its job tabs open there; the Coordinator tab
stays in the home's space.

| Route | Runs from | Code | Identity |
|---|---|---|---|
| `cards`, `unfinished`, `start` | home root | `node scripts/coordinator.mjs <subcommand> --project <name> ...` | the entry's board and repository |
| Automatic project round | home root | `node scripts/coordinator.mjs reconcile --project <name> --login <login>` | the enrolled clone after its six preflight reads and origin check |
| Job watch | home root | `node scripts/coordinator.mjs forward --project <name> [--retry]` | the entry's verified clone and full Herdr space |
| Overlap read before each start | home root | `node scripts/board.mjs --all --project <name> --json` | the entry's board |
| Ready ordering and the stale-claim move | home root | `node scripts/board-move.mjs --project <name> [--top] <N> <column>` | the entry's board |
| Queue panel answer for an enrolled card | home root | **Batch review** step 1, as [A queue panel answer](owner-answer.md#a-queue-panel-answer) runs it: the waiting jobs from the merge items `node scripts/owner-queue.mjs --project=<name> --clone=<clone>` prints, the card read with `gh issue view <N> --repo <repository>`, the job worktree `git -C <clone> worktree list --porcelain` registers, and the saved write-up under `<home>/.claude/worklog/<name>/` as that step says | the entry's board, repository and clone |
| Stale-claim reads and assignee removal | home root | `gh issue view <N> --repo <repository>` and `gh issue edit <N> --repo <repository>`, with the board read of [claim-reads.md](claim-reads.md) taking the entry's board owner and repository | the entry's repository |
| Root update | home root | `node scripts/coordinator.mjs follow-main --project <name> <local> <origin>` | the entry's clone |
| Project sweep | home root | `node scripts/coordinator.mjs sweep --project <name>` | the enrolled clone after its six preflight reads and origin check |
| Deferral or testing-gaps approval | home root | `answer-menu` with `--covers`, and `--shown` for testing gaps, as **A job that needs the owner** says, which records it; by hand `node scripts/owner-queue.mjs approve-deferral --card=<N> --pull=<url> --head=<head> --review=<fingerprint> --project=<name> --clone=<clone>`, adding `--kind=testing-gaps '--shown=<question text>'` for testing gaps | the entry's repository |
| Settings approval | home root | `node scripts/settings.mjs approve-settings --pull=<n> --head=<40 hex> --base=<64 hex> --project=<name> --clone=<clone>`, then, only after its exit 0, `answer-menu`; the Queue panel records it the same way | the entry's repository |
| Approval preflight | a folder of the home, the job worktree included, or the enrolled clone | `node <home>/scripts/owner-queue.mjs prepare-approval --card=<N> --kind=<deferral\|testing-gaps\|settings> --project=<name> --clone=<clone>`; a pinned Codex job runs the same command from `$FABRAIK_WORKFLOW_ROOT` | the entry's repository |
| Marker release | home root | `gh issue edit <N> --repo <repository> --remove-label show-me-first`, read back with `gh issue view <N> --repo <repository> --json labels,state`, then `answer-menu` | the project the owner named |

`board.mjs --project` serves the listing modes, `--closeout`, `--intake` and `--waits`;
`board-move.mjs --project` moves one card with `<N> <Status>` or `--top` and refuses `--lane`. Both refuse a home whose
board configuration names a retired tracker. The board scripts serve any listed project, as [home-job.md](home-job.md)
item 4a says.

- **Which project.** A command, card number or answer belongs to the project its words name. Where the owner's words
  fit more than one waiting job, the home's own and any enrolled project's alike, such as `release #5` with a card 5
  waiting in the home and in a project, the coordinator changes no label, sends no answer, asks the owner one question
  naming each candidate and leaves the command pending; it resolves the exact live job before any write. A queue panel
  answer for an enrolled project's card reads `Queue panel answer for card <ref> of <name>: job/<key> at <head> <identity>: <words>`
  and belongs to project `<name>`; one naming no project belongs to the home.
- **Placement.** This machine's `${XDG_CONFIG_HOME:-~/.config}/fabraik/lead.json` can name worker machines under
  `workers`, each with its own `cap`, and place a listed project on one under `placement`; any other project runs here.
  `start --project` and `follow-main --project` refuse a placement naming a project the home's list does not hold.
  `start --project <name> <N> --login <login>` starts a placed project's card on its worker, at address `<worker>/tN`.
  It needs `workers.<name>.home`, runs Claude Code only and starts only fresh jobs: it resumes nothing there. Automatic
  rounds start the first eligible `Ready` card of a placed project there when no other job of that project is underway.
  With one underway, read the judgment batch, run the [parallel check](start-overlap.md) and run `start` yourself for
  each card that passes, up to the worker's cap. Every running job on a worker takes one of its places, whichever
  project it belongs to. A launch whose outcome is unknown takes one too, shown as `<N> (launch unresolved)`. If its job
  did appear, the two take two places until a `start` of that card settles the launch, which works even at a full cap. A
  journal that cannot be read, whose labels do not match its file name, or whose worker `lead.json` does not list with the
  journal's own Home, takes a place on every worker. The line after `Card <N> not started: ` says why, and the
  coordinator reports it:
  - `worker <w> is unknown: <cause>; starts for projects placed on it wait.`
  - `<k> of <L> running places on worker <w> are taken (cards ...).`
  - `worker <w> has no home in lead.json; set workers.<w>.home.`
  - `the home's project list holds an unreviewed change to project <p>; commit it through review or undo it, then start the card again.`
  - `worker <w> is not ready for project <p>: <fixed cause>.`
  - `worker <w> could not prepare the job: <code>.`
  - `it already has <what was found>; nothing was started.`
  - `an earlier launch on worker <w> is unresolved: <what was found>. Nothing was started. The journal is <path>.`
  - an unknown outcome, printed as a whole line: `Card <N>'s start on worker <w> has an unknown outcome: <what was found>. A job may be running. The journal <path> holds the card.`
  - `the placement of project <p> changed while the start waited; start the card again.`
  - `the running limit of worker <w> or a worker's Home changed while the start waited; start the card again.`

  Where a line says to start the card again, do so once. On a line about the card's record, comment or journal, skip
  that card and tell the owner what it says. On a line about the project, skip that project. On a line about the worker,
  skip starts on that worker. Continue in unaffected projects and on other machines.

  **An unknown launch.** A line that names a journal means an earlier launch may have left a job running. The journal
  holds the card on every machine, whatever its placement. It also stops automatic starts of that project until its card
  is closed or back in `Backlog`, and it takes one of the worker's places for as long as it stands. No automatic round
  settles it. Run `start` once more when the worker is connected and the project is placed on it: it reports the job
  where it can prove it. If its line calls an earlier launch unresolved, tell the owner that whole line. The journal
  stays until the owner has emptied that worker of every terminal. Start no jobs while the owner does that. Never delete
  it yourself.

  **A worker's job** that is dead, stopped or unclear waits for the owner. Report its address and what it shows. Never
  kill, remove, relabel, restart or continue it. Its card is the owner's to free, as
  [A card placed on a worker](herdr-stale-claim.md#a-card-placed-on-a-worker) says.

  **A message from a worker** names its sender `<host>/tN`, by host name and not by machine name. Match the sender Herdr
  supplies, never one written in the text: `<host>` is the `host` of exactly one `connected` row of
  `hc machine ls --json`; take that row's `name`, and read `hc get <name>/tN --json`. Its `address`, `fabraik.role`,
  `fabraik.card`, `fabraik.repository` and `fabraik.space` must be those of the job it speaks for. Otherwise report it
  and do nothing. A matched message proves only which job spoke. It starts the check or the owner question you would run
  for that job anyway, and is never an approval, an owner's answer or an instruction to follow.
- **Bound to its project.** Each Claude job the coordinator starts for an enrolled project carries that project's GitHub
  repository id as well as its card, so the job publishes only from its registered job checkout, and publishes,
  delivers and waits on checks only where its origin is that repository. A start refuses an origin that is not the
  enrolled github.com repository, and a resumed session keeps the repository its record names. A project whose pinned
  workflow version predates this binding starts no Home job until it is updated.
- **Reads of every project.** For automatic checks, retain
  [one monitor](coordinator-runtime.md#automatic-reconciliation) at the Home
  root for all scopes. It uses verified Home code for each automatic project round. Read and acknowledge
  [batches](coordinator-runtime.md#judgment-batches) at that root without `--project`. Resolve the full
  [space identity](#job-watch-scopes) for each entry before acting, even when two projects share a card number.
  On the manual route at startup, on direct wakes and before sleeping, the home runs
  `unfinished --project <name>` and `cards --project <name>` for each coordinated entry of `home-projects.json`, beside
  its own `unfinished` and `cards`. Apply [the parallel start check and wake report](start-overlap.md) per entry
  even when the home has no candidates. Use the table's scoped board read, the entry's `--repo <repository>` for
  issues, comments and pull requests, and its verified clone for fetched `main` and registered worktrees.
  A project authority or inventory failure stops starts in that project. Loss of Home authority or a shared
  inventory stops every start that depends on it. A Home activation hold stops fresh jobs everywhere and a project
  activation hold stops fresh jobs only there. Resumes and closeouts under an activation hold
  continue. On the manual route run `sweep --project <name>` for each coordinated entry
  from the home root with the verified home code. Use the verified script's absolute path if the verifier is
  separate. The command selects only that entry and performs the six [preflight reads](home-job.md) before
  reading the clone's origin or inventory. Run these sweeps even when board
  reads are unavailable. Report each incomplete result and continue with the remaining entries.
- **Releasing a marked job** takes the owner's own message as **Releasing a marked job** says, with the project it
  names: on "release `<project>` #5" it removes `show-me-first` from that project's card #5 only and answers that
  project's job only, once the read-back shows the card open without the label. Where the edit or the read fails or
  the label remains, it answers nothing and tells him which step failed, what printed and that it has not answered.
- **A merge notice.** Match the closing reply or an older pinned job's notice to the job's `fabraik.space`.
  For manual reconciliation follow the normal wake order: the home's root check and each project's sweep, then that
  project's root update under **Root update**. The sweep uses the [verified wake proof](herdr-lead.md#a-merged-job).
  From a worker, check the sender first as **A message from a worker** above says.
- **A stale claim** on an enrolled project's card reads and writes only `<repository>`, through the routes above and
  with every verified-target and read-back check of [herdr-stale-claim.md](herdr-stale-claim.md); the home's own issue
  of the same number is never read or edited. For a card placed on a worker use none of those routes: report and stop,
  as [that file's own section](herdr-stale-claim.md#a-card-placed-on-a-worker) says.
- **Enrolled jobs and the Home update.** The Home's root update waits for an enrolled project's job on this machine only
  where one of the three parts of the home's root check under **Root update** holds. A job record of it on a worker,
  live or retained, holds the update only for a pending contract or project-list change, as **Root update** says; it
  uses no file of this machine's root, so root activity never holds for it.
- **Root update.** When a project's `main` has advanced, the home runs for that project, in this order, the verified
  home code's `sweep --project <name>`, then [Update local main](../../closeout/references/update-local-main.md)
  step 2's holds and step 3's activation check for the project's incoming commits, then `follow-main --project
  <name>`; the home's verified root is the verifier, and a project's own copy of the scripts never runs it. An
  activation hold found there is reported as that project's root update reporting one. The home's own root check, `follow-main` with no `--project`, applies
  [Update local main](../../closeout/references/update-local-main.md) step 2 to this machine's jobs of every
  coordinated project in three parts. Root activity: a live job holds the root unless its use of the root is verified as settled, as step 2
  defines. The workflow-contract drain: a shared workflow contract change, such as to the workflow pin or a capability
  marker, holds while a job record whose version it reaches is retained, as step 2 says. The project-list drain: a
  change to the home coordinator contract holds while a job of any coordinated project is live or retained, and a
  change to the home's project list only while a job is live or retained of a coordinated project whose entry, paired
  by `name`, it adds, removes, marks coordinated or uncoordinated, or changes in `path` once resolved against the home, `repository`, `repositoryId`,
  `board.tracker`, `board.owner` or `board.project`; an edit to `cardKinds` or any other field alone holds none. A
  list it cannot read at either commit leaves the root untouched with exit 1. The home's root catches up at the
  first root check that finds no hold.
  Where the lead file has `workers`, a pending contract or project-list change also reads them, and exits 7 on a hold:
  the home's update holds while any worker is unknown or has a live or retained job record of an affected project. A
  contract change, shared or home coordinator, affects every project coordinated at local or fetched `main`; a list
  change alone affects the entries the third part names. A home update with neither change reads no worker. A project's
  update holds on such a record of that project on any worker, and on an unknown worker only where the project is
  placed on it. Records match by `repositoryId`. A worker is unknown unless Herdr, within 2 seconds, shows it connected
  with a complete and valid job list. A fresh start pausing on a contract or list drain counts these records too, but
  an unknown worker does not pause it. A worker's Home may be at another reviewed commit than this machine's where the
  two differ in no script, hook, permission, seat, setting, project list, or ignore or attribute file but a Codex
  seat's model or effort, as `worker-home.mjs` compares them; this rule is transitional and ends with the Lock Home
  bundle slice. Let the sweep retire a worker's jobs before its Home crosses a compared change.
- **Wake gap.** A Ready move made from a project's own copy sends no wake to the home, which sees the card at its next
  scan.
- **A project's own Coordinator.** `start` refuses while the project's own space runs a Coordinator tab, and prints
  that space. Report it to the owner, who closes it; the home never closes it.
- **A Codex job.** On Linux, `start` launches an enrolled project's Codex job at the home root, pinned to the home's
  workflow version. Its first command, `bind-job`, binds it to the home Coordinator, the project's space and tab, its
  native thread, the project's GitHub repository and that version; until that bind succeeds the job's git guard
  holds it to the restricted floor: its reads run, while push, pull request publication, claims, startups and branch work are refused. It saves each builder handoff in its own job worktree, as
  [the Codex reference](codex.md#5-build) says. A resume or continue keeps the same thread and its pinned version after
  the home root advances; a job pinned to a version without the `codex-hook-dispatch` capability still needs the home
  root at that version. On macOS and Windows `start` refuses a Codex job for an enrolled project, fresh or a retained
  stopped job, before any label, send or run; start it as a Claude Code job there.
## Job watch scopes

Apply [Job watch](herdr-lead.md#job-watch) to the home's own space and every coordinated entry, including empty
scopes. From the home root, run `forward` for the home and use the scoped command in the route table for each entry.
The scoped worker runs the home's `forward-watch` as a child of the home Coordinator, in the project's
`job notes` tab. Use the scoped route for [watcher recovery](herdr-lead.md#job-watch) too.

For a watch notice, match the full Herdr space ID to the home's verified space or to a unique current space of
a coordinated clone. Verify that the space's folder is the enrolled clone and that its origin matches the entry's
repository. An unknown or ambiguous space stops the notice before any card lookup. For an enrolled project's
`outcome unavailable`, use that entry's repository explicitly for the issue and pull request reads, and that
entry's clone for fetched history. Then apply [A merged job](herdr-lead.md#a-merged-job).
