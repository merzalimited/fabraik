# Guard loosenings: Settings, seats and approvals

The exact boundaries of the approved guard loosenings in this subsystem, indexed in
[the ledger](../GUARD-LOOSENINGS.md). Each boundary is the owner's approval as written and grants only what it states.

## L1

PR / Card: Predates public history (60def4f)

A consumer's seat setting values, its absences and its settings file's other keys, within the bounds "Shared
workflow adoption" and the `shared-files` skill under "Repository settings and requirements" set.

Guard test:

- None recorded

## L8

PR / Card: Predates public history (60def4f)

A pre-approved run session that a Herdr coordinator started, marked `FABRAIK_COORDINATED_JOB=1` at its launch, lets the Claude Code hook `.claude/hooks/owner-menu.mjs` answer that session's Claude Code permission prompts and plan approvals from an answer file the queue panel writes under the Herdr home, where before only a keypress in the job's tab answered them, including calls Claude Code would otherwise refuse because no prompt can be shown. It allows one call at a time, never with a lasting permission rule, and takes an allow from the panel only where the panel showed the whole call: a call the panel cannot show whole, or whose text looks like it holds a credential, takes no allow there. Any process of the owner's account can write the panel's answer file or the launch mark, so this stops a session running work on text it merely read, not one that writes the record itself.

Guard test:

- `ANTI-REGRESSION: a permission prompt takes an allow from the panel only where the panel showed the whole call, and never with a lasting permission rule` in `scripts/lib/owner-menu.test.mjs`

## L11

PR / Card: #936

An agent acts on the owner's behalf inside this project and reports, where before an action the owner gates did not name read as one to ask about: it takes unasked any action that serves its card or its role, that it can itself put back and that stays inside this project, as "Owner gates" says; work beyond the card is bounded by this project's own repository and board rather than by what the workflow prescribes; on the GitHub Projects tracker a session moves to `Ready` unasked a `Backlog` card whose latest `Ready when:` comment, from the owner's account and newer than the card's last body edit, names an event that has happened, as the `resume` skill says, a comment that counts as the owner's acceptance of the card's current scope and that a session writes only when it moves a card out of `Ready`; and an `architect`, `oracle` or `security-reviewer` dispatch that names no result file takes the default its charter names. These loosen sentences, not a guard: no hook, permission rule or ruleset refuses these actions. The owner decided this on card #936, accepting that the account cannot tell his marker from a session's. Every owner gate and guard applies as before.

Guard test:

- `ANTI-REGRESSION: the git guard admits the board writes an agent takes unasked inside the project` in `scripts/lib/unsafe-git.test.mjs` (pins only that the git guard admits the board writes)
- Review cases: The sentences are checked in the review recorded in card #936's pull request against one allowed and one refused case each. Acting: a label added to its own card is done and reported; publishing a parked job's draft on a bare `park` still asks. The project bound: a comment on its own card is done; an issue opened in another repository, or a webhook added to this one, goes to the owner. Trigger cards: a marker naming an issue now `CLOSED` moves the card; a marker older than the last body edit, or followed by a `Readied:` comment from that account naming it, leaves it. Seat defaults: a pathless `architect`, `oracle` or `security-reviewer` dispatch writes `<branch>-plan.md`, `<branch>-oracle-brief.md` or `<branch>-security-review.md` and names it in the reply; recovery from a capped attempt whose reply names no file it wrote carries nothing forward.

## L18

PR / Card: #928

On card #928 the owner approved adding the `Agent` tool for the primary and supplemental Claude Code
reviewers to start only their own read-only `explorer`. Both reviewers retain their previous tools and privileges.
On Claude Code and Codex, the primary reviewer, supplemental reviewer, architect, oracle and security reviewer may
start only `explorer`.

Guard test:

- `ANTI-REGRESSION: protected Claude seats expose Agent while preserving their other tools` in `scripts/lib/repo-invariants.test.mjs`
- `ANTI-REGRESSION: protected Claude seats may delegate only to explorer` in `scripts/lib/handoff-check.test.mjs`
- `ANTI-REGRESSION: protected Codex seats may delegate only to explorer` in `scripts/lib/codex-hook-adapters.test.mjs`

## L22

PR / Card: #1157

On card #1157 the owner approved that the seat policy no longer refuses a costliest model on any
seat. A seat settings file may name any model the agent check knows on any seat, where before Fable was refused
off the `oracle` seat and Astra off the `architect`, `oracle` and `security-reviewer` seats. At the direct-route
gate, a setting-only seat change naming such a model already passed the path admission; it now also gets the
`setting-only` mark, so the local pre-push hook skips lint for it as for any other
setting-only seat change. The model limits under "Runtime notes" are now defaults the owner's instruction or
settings file overrides, held by that sentence and by review: no check stops a session that changes a seat's model
without the owner's word. The turn limits of the `oracle` and `security-reviewer` seats, the refusal of `inherit`
and the refusal of a model the agent check does not know stay.

Guard test:

- `ANTI-REGRESSION: 1157 a costliest model on another seat passes the seat policy` in `scripts/lib/check-agents.test.mjs`

## L29

PR / Card: #1201

On card #1201 the owner approved that the handoff hook no longer checks an architect handoff, where before
it refused one that did not follow the architect's template. The architect, oracle, security reviewer and both reviewers still start
only an `explorer`.

Guard test:

- `an architect handoff passes with no format check` in `scripts/lib/handoff-check.test.mjs`

## L30

PR / Card: #1201

On card #1201 the owner approved that the handoff hook admits a helper request from an identified caller
whose seat type it cannot read, where before it refused the request. A caller whose seat type is readable and protected still starts only an
`explorer`, as L18 says.

Guard test:

- `Claude handoff wire admits an identified caller with unreadable type` in `scripts/lib/handoff-check.test.mjs`

## L31

PR / Card: #1201

On card #1201 the owner approved that the handoff hook no longer refuses a `strict-tdd` implementation
handoff for lacking a recorded red, and no longer refuses a builder handoff for an unfilled slot or an instruction to prove
its own mutation. The coordinator reads the red receipt from the run log before it dispatches an implementation.

Guard test:

- `Claude handoff wire admits a strict-tdd implementation with no recorded red` in `scripts/lib/handoff-check.test.mjs`
- `a Codex strict-tdd implementation dispatch with no recorded red is admitted` in `scripts/lib/codex-hook-adapters.test.mjs`
- `a builder handoff is not refused for an unfilled slot or a revert instruction` in `scripts/lib/handoff-check.test.mjs`

## L32

PR / Card: #1201

On card #1201 the owner approved that the handoff hook requires a builder handoff to carry only a
`Working directory:`, a real `Focused verification command:` and a `Construction mode:`, each on one line, where before
it required every line of the template. The Codex handoff binding and the refusal of an unreadable payload stay.

Guard test:

- `the guard's required-field list is the documented one` in `scripts/lib/handoff-check.test.mjs`

## L36

PR / Card: #1121

On card #1121 the owner approved that the allow-listed `node scripts/board.mjs *` and `node
scripts/board-move.mjs *` serve, with `--project <name>`, every project the home's `.agents/home-projects.json` lists,
where before they served only an entry marked `"coordinated": true`. The bound: a name the list does not hold is refused before any GitHub call; the entry
keeps its clone origin and board owner checks; the Herdr coordinator still starts only an entry marked `"coordinated":
true`; `board-claim.mjs` stays off the allow list, so its `--project` claim prompts; and `board.mjs --waits --project`
judges only a `--worktree` that git registers for the entry's clone, that is its own checkout's top level and
that shares the clone's common git folder.

Guard test:

- `board-move: --project moves a listed project's card that is not enrolled, and refuses a name the list does not hold` in `scripts/lib/board-move.test.mjs` (pins the reach and the unlisted refusal)
- `board: --waits --worktree is refused unless the path is a registered worktree of the listed project's clone` in `scripts/lib/board.test.mjs` (pins the `--worktree` bound)

## L38

PR / Card: #1290

On card #1290 the owner approved adding Claude Code's `Write` tool to the `architect`, `oracle`,
`explorer`, `reviewer`, `reviewer-supplemental` and `security-reviewer` seats, the owner action that card names, limited
to Write on those six seats and nothing else. Each already holds Bash, which can write any file, so Write adds no
capability: it makes the file its charter names a visible tool call that Claude Code's worktree check does not refuse.
Each keeps its other tools, its `permissionMode` and its delegation only to `explorer`, and `tester` stays without
Write.

Guard test:

- `ANTI-REGRESSION: protected Claude seats expose Agent while preserving their other tools` in `scripts/lib/repo-invariants.test.mjs`
- `ANTI-REGRESSION: exactly the writing Claude seats hold Write, and explorer and plan-reviewer keep their exact tools` in `scripts/lib/repo-invariants.test.mjs`
- `the tester seat has no Edit or Write tool on Claude Code and a workspace-write sandbox on Codex` in `scripts/lib/repo-invariants.test.mjs`

## L58

PR / Card: #393

On card #393 the owner approved that his one pick in the Queue panel records his approval of a Herdr job's
settings change past Tier 2, where before every such approval also needed him to allow the exact command at a permission
prompt. `queue.mjs answer-menu` runs `approve-settings` without that prompt only for a waiting settings question, whose
last line the panel showed and sent back unchanged, for that line's card, pull request, commit and settings policy. The
residual risk he accepted: every process runs under his account, so an agent in a terminal outside Herdr, or one that
strips its terminal mark, could imitate that pick while such a question waits. A pick marked as the panel's from a terminal
carrying Herdr's mark, any pick under a Herdr job's launch mark, a Coordinator's or Chief's answer and an enrolled
project's settings change record nothing. The direct command keeps its permission prompt, the Coordinator keeps that
prompted route, a Herdr job's own attempt and every raw status write stay refused, and the writer still checks the pull
request, commit and policy.

Guard test:

- `ANTI-REGRESSION: a settings pick records the approval only from the owner's panel` in `scripts/lib/herdr-queue-approvals.test.mjs`

## L82

PR / Card: #578

A waiting question, plan approval or permission prompt of a Claude Code job on an enrolled worker can be answered from the Queue panel of the machine that dispatched it, where before only an answer file written on the worker or a keypress in the job's tab answered it. `queue.mjs remote-answer` relays one answer through `hc exec` to `worker-answer` in the workflow copy named by the job's own launch record, which must be the copy the lead file's Home path gives. That matches the job's recorded path, label and launch argument, and proves nothing about the copy's content: a job's copy is verified once, when the job is prepared, and no copy is verified again, or checked for having been prepared, before `worker-menus` reads the questions, on every refresh, or before `worker-answer` takes an answer. So where a process of the owner's account on the worker alters a prepared copy, or starts a terminal that names a copy no preparation ever checked, that copy's script runs there on each read and can receive an answer the owner gives. The owner accepted both cases on #578. `worker-answer` publishes it only for the ask whose ID, file digest and terminal generation were shown, only where no answer is saved, and within L8's limits on what a permission answer may allow. It never takes a delivery, marker or approval question. `remote-answer` refuses a Herdr terminal, a coordinated job and any answerer but `panel`, which stops a job or Coordinator that uses the documented command, and `worker-answer` repeats that for one run directly on the worker. `hc exec` carries no mark of who started it, so neither check proves that the owner pressed: any process of the owner's account on either machine can run the worker's command or write the answer file itself, the limit L8 already states.

Guard test:

- `ANTI-REGRESSION: worker-menus prints a clean ask whole and nothing of a question or plan that looks like it holds a credential` in `scripts/lib/herdr-queue-menus.test.mjs`
- `ANTI-REGRESSION: worker-answer takes only the exact ask the panel showed` in `scripts/lib/herdr-queue-menus.test.mjs`
- `ANTI-REGRESSION: worker-answer refuses any second answer, the same one included, changes no file, and checks the binding first` in `scripts/lib/herdr-queue-menus.test.mjs`
- `ANTI-REGRESSION: a worker reply that is truncated, oversized, malformed or credential-bearing gives no item and none of its text` in `scripts/lib/herdr-queue-menus.test.mjs`
- `ANTI-REGRESSION: remote-answer reaches only the machine, job and workflow copy it was shown, never from a Herdr terminal or for another answerer, and reports a lost reply as unconfirmed` in `scripts/lib/herdr-queue-menus.test.mjs`
