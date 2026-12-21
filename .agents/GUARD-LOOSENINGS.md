# Approved guard loosenings

This page is the one home of the guard loosenings the owner has approved. It belongs to the first standing security
guarantee in [AGENTS.md](../AGENTS.md#surfaces), Guard outcomes. Read it before changing or reviewing a guard. A section
name in quotation marks with no file named is a section of `AGENTS.md`.

These loosenings are approved.

## L1

PR / Card: Predates public history (60def4f)

A consumer's seat setting values, its absences and its settings file's other keys, within the bounds "Shared
workflow adoption" and the `shared-files` skill under "Repository settings and requirements" set.

Guard test:

- None recorded

## L2

PR / Card: Predates public history (60def4f)

The administrator role, which the owner alone holds, may bypass the required checks on `main` for the direct
route and the settings save; a push to `main` that skipped the local push hook is a finding whatever it carries, and so is a second holder of
that role or a write deploy key.

Guard test:

- None recorded

## L3

PR / Card: Predates public history (60def4f)

A cloud build session acts on GitHub as the owner through tools no hook observes, bounded only by the `resume`
skill's Cloud build, and any GitHub write it does not allow is a finding. A cloud routine the owner creates acts with
the owner's GitHub identity, so GitHub admits it by that bypass too. Any merge or push to `main` by a routine is a finding.

Guard test:

- None recorded

## L6

PR / Card: Predates public history (60def4f)

A session may suppress duplicate local lint execution for a non-main push only with matching successful repository-root execution receipts marked `scope=root`, for the current clean head named by every nondeleted pushed ref, and may suppress duplicate Stop lint only with a matching successful root-execution receipt for the same head and current working-tree fingerprint. Legacy unscoped, nested and unknown-scope evidence cannot qualify. These unauthenticated writable logs prevent accidental duplication: a session able to write them can forge receipts and suppress that check. Known tool or dependency invalidation requires rerunning the affected check; the reader does not observe it. No receipt reuse applies to a push containing `refs/heads/main`, mixed pushes included; the distinct setting-only case remains as defined in `docs/TESTING-STRATEGY.md`. Required GitHub and native checks gate protected-branch merges, not every draft or tag push. Existing product/main gates, Git Large File Storage handling and runtime hook-bypass refusals remain effective.

Guard test:

- `ANTI-REGRESSION: pre-push reuses only applicable clean-head evidence and retains every fallback and distinct gate` in `scripts/lib/prepush.test.mjs`
- `ANTI-REGRESSION: Stop reuses matching lint evidence and retains every fallback and product gate` in `scripts/lib/verify-green.test.mjs`
- `ANTI-REGRESSION: run-log rejects receipt-forging label controls before execution` in `scripts/lib/run-log.test.mjs`
- `ANTI-REGRESSION: local receipts require verified repository-root execution` in `scripts/lib/run-log.test.mjs`

## L7

PR / Card: Predates public history (60def4f)

In a tree whose `src/` holds the source of every shared file, as the canonical repository's does, the contract test requires every manifest entry at the root whatever its settings file leaves out, because every install copies from that root. That test holds every other tree to its settings file, and install and release update hold every adopter to its own settings file whatever its `src/` holds.

Guard test:

- The contract test (no title recorded)

## L8

PR / Card: Predates public history (60def4f)

A pre-approved run session that a Herdr coordinator started, marked `FABRAIK_COORDINATED_JOB=1` at its launch, lets the Claude Code hook `.claude/hooks/owner-menu.mjs` answer that session's Claude Code permission prompts and plan approvals from an answer file the queue panel writes under the Herdr home, where before only a keypress in the job's tab answered them, including calls Claude Code would otherwise refuse because no prompt can be shown. It allows one call at a time, never with a lasting permission rule, and takes an allow from the panel only where the panel showed the whole call: a call the panel cannot show whole, or whose text looks like it holds a credential, takes no allow there. Any process of the owner's account can write the panel's answer file or the launch mark, so this stops a session running work on text it merely read, not one that writes the record itself.

Guard test:

- `ANTI-REGRESSION: a permission prompt takes an allow from the panel only where the panel showed the whole call, and never with a lasting permission rule` in `scripts/lib/owner-menu.test.mjs`

## L9

PR / Card: #873

The pre-approved `node scripts/merge-watch.mjs *` may, for a pull request watch, create one forwarding webhook on the watched repository through `gh webhook forward`, delete only the webhook ID it recorded while its own forwarder ran, and end only processes whose recorded identity (process ID, creation time and arguments) matches, where before it only read GitHub. The command runs the `gh-webhook` extension installed on the machine (installed with `gh extension install cli/gh-webhook`, at whatever version is installed) under the owner's GitHub login, so the extension is trusted like gh itself. The owner signed this off on card #873 at planning: the watch may create and delete one forwarding webhook on the watched repository, removed when it ends. A webhook the watch cannot prove its own is never deleted: the next watch stops and names it with the command that deletes it.

Guard test:

- `ANTI-REGRESSION: the merge watch writes nothing to GitHub but its own forwarding hook` in `scripts/lib/merge-watch.test.mjs`
- `ANTI-REGRESSION: the watch ends only processes whose recorded identity matches` in `scripts/lib/merge-watch.test.mjs`

## L10

PR / Card: #930, #936, #1211

A Herdr coordinator opens with no tool denied, where before its tools denied most `gh` commands and every repository command that reaches a tracker: every `gh` and repository command is open to it, under the `auto` permission mode of Claude Code or of Antigravity, whose own classifier or reviewer may still refuse an action. The Coordinator section of [the Herdr lead reference](skills/resume/references/herdr-lead.md#coordinator) has it read the board through the coordinator commands first, run any other command when they do not answer what it needs, fix what it finds wrong in its project's cards and then tell the owner, move a card to `Ready` unasked only as the `resume` intake admits one, file a card unasked only as a suggested card in `Backlog`, remove its login and move the card to `Ready` without asking only where the card is still in `In progress` and its own dead job's transcript holds that job's successful `board-claim` result confirming the card's latest claim, leaving that job's terminal record to the owner, relay the owner's answers to its jobs in his words and answer itself only an ordinary question that asks no gate's yes and is settled whole by the card's approved outcome and criteria, his own message, a standing rule on fetched `main` or in his own words, or a choice the card leaves to agents, reporting each, ask the owner only through its question menu, and never give a gate's yes for him. No count of GitHub calls limits it or its jobs; it waits out the rate-limit refusal GitHub itself makes until the reset GitHub names. The git guard and every owner gate apply to it as to any session in the root checkout; on Antigravity the guard's refusals reach it through the `fabraik-guard` plugin hook, which refuses, asks before a settings save and never approves. The owner decided this on cards #930, #936 and #1211.

Guard test:

- `ANTI-REGRESSION: an Antigravity shell command meets the same git guard and the hook never approves` in `scripts/lib/workflow-contract.test.mjs`
- `ANTI-REGRESSION: the coordinator opens in the project space at the settings model and effort with no tool denied` in `scripts/lib/coordinator.test.mjs` (pins that it opens with no tool denied)
- `ANTI-REGRESSION: the git guard admits the board writes an agent takes unasked inside the project` in `scripts/lib/unsafe-git.test.mjs` (pins that the git guard admits those writes)
- Review cases: The sentences are checked in the review recorded in card #936's pull request against one allowed and one refused case each. Ready move: an owner-account `Ready when: PR #120 merges` marker, newer than the last body edit, moves the card once #120 shows `MERGED`; the same marker after #120 closed unmerged leaves it. Suggested card: `Proposed: x` filed unasked in `Backlog` is allowed; an ordinary card filed unasked waits for step 4 approval. Claim repair: a card in `In progress` whose latest claim URL ends the Free outcome of the dead job's own standalone claim command is repaired; one whose URL appears only after a `--check` call in the same command, or a card already in `Ready`, goes to the owner. Answering: a question a rule on fetched `main` settles is answered with the rule named; one only a rule on the job branch settles, or a menu holding `Yes, deliver`, goes to the owner.

## L11

PR / Card: #936

An agent acts on the owner's behalf inside this project and reports, where before an action the owner gates did not name read as one to ask about: it takes unasked any action that serves its card or its role, that it can itself put back and that stays inside this project, as "Owner gates" says; work beyond the card is bounded by this project's own repository and board rather than by what the workflow prescribes; on the GitHub Projects tracker a session moves to `Ready` unasked a `Backlog` card whose latest `Ready when:` comment, from the owner's account and newer than the card's last body edit, names an event that has happened, as the `resume` skill says, a comment that counts as the owner's acceptance of the card's current scope and that a session writes only when it moves a card out of `Ready`; and an `architect`, `oracle` or `security-reviewer` dispatch that names no result file takes the default its charter names. These loosen sentences, not a guard: no hook, permission rule or ruleset refuses these actions. The owner decided this on card #936, accepting that the account cannot tell his marker from a session's. Every owner gate and guard applies as before.

Guard test:

- `ANTI-REGRESSION: the git guard admits the board writes an agent takes unasked inside the project` in `scripts/lib/unsafe-git.test.mjs` (pins only that the git guard admits the board writes)
- Review cases: The sentences are checked in the review recorded in card #936's pull request against one allowed and one refused case each. Acting: a label added to its own card is done and reported; publishing a parked job's draft on a bare `park` still asks. The project bound: a comment on its own card is done; an issue opened in another repository, or a webhook added to this one, goes to the owner. Trigger cards: a marker naming an issue now `CLOSED` moves the card; a marker older than the last body edit, or followed by a `Readied:` comment from that account naming it, leaves it. Seat defaults: a pathless `architect`, `oracle` or `security-reviewer` dispatch writes `<branch>-plan.md`, `<branch>-oracle-brief.md` or `<branch>-security-review.md` and names it in the reply; recovery from a capped attempt whose reply names no file it wrote carries nothing forward.

## L12

PR / Card: #951

On card #951 the owner approved clearing the review part of the `check` hold for routine `code` tier work
on the already-authorized dual-runtime route when the Claude Code primary reports a usage limit, a login failure or a
service interruption and a fresh independent Codex primary completes the review of the frozen final tree. The `board waits` judgement requires a settled review and a valid [Codex primary fallback](skills/resume/references/review-routes.md#codex-primary-fallback)
declaration. Before publication it reads the saved write-up. When judging an open pull request, it requires the same
valid declaration in the saved write-up and the published body. The judgement checks the shape of this account-controlled
declaration. The reviewer checks the underlying attempt and verdict. Sign-off, authorization, testing, required checks
and every other hold still apply.

Guard test:

- `ANTI-REGRESSION: evidenced Codex fallback clears only the routine review hold` in `scripts/lib/merge-evidence.test.mjs`

## L13

PR / Card: #967, #929, #935, #1042

On card #967 the owner approved that a Herdr job, on either runtime, merges a card taken from `Ready` with
no owner question unless the card carries `show-me-first`, and that removing the marker is the only approval of a marked
card. On card #929 the owner approved the Codex Herdr job route under the existing same-account trust model, and on card
#935 that a coordinated job pushes `main` directly. The guard marks a Herdr job by the launch mark of L8
or by the Codex Herdr binding it verifies, and for that job only:

- It holds only the marker, the head its review named and, at a merge, an owner-deferred finding, or a disclosed `Failed:` or `Untested:` line, the owner's approval does not cover, a deferring body lacking its `Failed:` or `Untested:` line, or an `Untested:` line still reading `run-before-merge`, as L57 bounds it, and, for a body deferring nothing, a Review block that is not valid or the owner's approval of testing gaps L67 bounds. It reads no other wait reason, `waitForOwner` level, review tier,
  note, receipt, menu answer, card comment or fix line: the session judges `check` and `screenshot` from
  `node scripts/board.mjs --waits <card> --herdr`, and GitHub's required checks gate the merge. Only its own card's
  labels count, so a marker the owner removed carries through every later repair, and a marker added again holds again.
- It admits a ready or merge only for a pull request whose head is HEAD, the merge carrying
  `--match-head-commit <full head>` and the pull request number, and only where the saved write-up and the published
  body each carry exactly one `Reviewed commit: <full commit ID>` line under `## Evidence` naming that head. A ready or
  merge where either line is missing, doubled or names another commit is refused.
- It admits a push to `main` only as the checked squash of the version the job showed, `git push origin HEAD:main` for
  a Claude Code job and `git push --no-follow-tags origin <squash>^{object}:refs/heads/main` for a Codex job: HEAD is one
  commit on fetched `main` with the tree of `ORIG_HEAD`, `core.hooksPath` is `.githooks` and `.githooks` is fetched
  `main`'s, so the pre-push hook on the remote's `main` judges the push, and the saved write-up carries the same single
  line naming the head it squashes. No other run session pushes `main`.
- It never clears the marker: the guard refuses a plainly written `gh` or `queue.mjs` call that removes the label from the
  card, renames or deletes it, or writes the label endpoints with a plain `PUT`, `PATCH` or `DELETE` method, reading
  through `-R` and `--repo`, and refuses it to a Codex job whose Herdr binding cannot be read as well, with
  `a Herdr job never clears the show-me-first marker: the owner removes it`. Removing another label, and recolouring
  or describing the marker, stay admitted.
- A job waiting in `Awaiting push` restarts while its card carries the marker, and the Codex delivery hook
  `.agents/herdr/fabraik-codex-delivery.mjs` and its start-up check are gone, so a Codex launch carries no hook setting
  and only the Bash guard is verified.

The guard judges plainly written calls from the account's one trust model: any process of the owner's account can edit
a label, so this stops a session clearing its own hold by accident or on text it merely read, not one that works
around the guard. The `Reviewed commit:` line is written by the job itself: it binds the merge to the head the job names
as reviewed. On card #1042 the owner approved that this is the head the review covered or the head a clean final rebase
carried that review to, as [the merge route](skills/resume/references/herdr-job.md#the-merge-route) defines it, with a
`Review carried from:` line beside it naming the head the review covered. Only the review folders show the review
covered that head, and only the job's own comparisons decide a carry: the guard reads neither that line nor those
comparisons. The pinned merge's allow entry is the one L69 names.

Guard test:

- `967 a Claude Code Herdr job merges only the pinned checked head` in `scripts/lib/unsafe-git.test.mjs`
- `967 a Herdr publication needs the head its review named` in `scripts/lib/unsafe-git.test.mjs`
- `967 a Herdr direct push to main needs the head its review named` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a Herdr job never clears the show-me-first marker in its plain forms` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a coordinated job pushes main only as the squash of the version it shows, and no other run session pushes main` in `scripts/lib/unsafe-git.test.mjs`
- `929 pins a Codex Herdr pull request merge to the checked head` in `scripts/lib/unsafe-git.test.mjs`
- `929 pins a Codex Herdr direct push to the checked squash` in `scripts/lib/unsafe-git.test.mjs`
- `967 a held Claude delivery ends at the armed head's passed checks` in `scripts/lib/merge-watch.test.mjs`
- `967 a Codex Herdr job whose binding cannot be read never clears the show-me-first marker` in `scripts/lib/workflow-contract.test.mjs`
- `967 a held Claude delivery arms only a pull request with no auto-merge request` in `scripts/lib/coordinator.test.mjs`
- `967 a held Claude delivery stops before the webhook when GitHub does not confirm the armed repository` in `scripts/lib/coordinator.test.mjs`
- `967 an Awaiting push card restarts only while it carries show-me-first` in `scripts/lib/coordinator.test.mjs`
- `967 sends Herdr delivery instructions only to Codex Herdr jobs` in `scripts/lib/coordinator.test.mjs`
- `967 holds real Codex child launch until the Bash guard is verified` in `scripts/lib/coordinator.test.mjs`
- `967 board --waits --herdr prints the Herdr verdict` in `scripts/lib/board-cli.test.mjs`
- `967 a merge report says when only its route decides` in `scripts/lib/owner-queue.test.mjs`

## L14

PR / Card: #998

On card #998 the owner approved that the Herdr delivery forms of `scripts/merge-watch.mjs` pass over a
top-level key of the job's own settings file that their copy does not know, where before they refused it. They still
refuse every other fault the settings check finds at the top level of the file, and the pull request's own required check judges the new key.

Guard test:

- `ANTI-REGRESSION: Herdr delivery holds and readies a pull request whose settings add a key its pinned copy does not know` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: Herdr delivery refuses a malformed or forbidden settings file before any delivery step` in `scripts/lib/coordinator.test.mjs`

## L15

PR / Card: #1019

On card #1019 the owner approved that, in any repository, the shared end-of-turn hook on both runtimes
treats an `npm run lint` exit 75 as could-not-verify and lets the turn end with that reason, where before it blocked
the turn. In this repository only the static checks produce exit 75, and only when they could not run with no finding
before it: a pinned tool's failed download or an unsupported platform. A digest mismatch, a pin whose URL is not https
and every finding still exit 1, and every other nonzero lint exit still blocks the turn. Pre-push and the required
check still refuse exit 75 like any other failure.

Guard test:

- `ANTI-REGRESSION: Stop treats lint exit 75 as could-not-verify and blocks every other failure` in `scripts/lib/verify-green.test.mjs`

## L16

PR / Card: #1051 (folded into #1039)

On card #1051, folded into card #1039, the owner approved that the drift check in
`scripts/lib/workflow-pin.mjs` compares the pinned commit's copy and the integration checkout's copy of each shared
contract other than the settings file by one rule: CRLF and LF count as the same; every other byte must match
exactly. This holds whatever Git configuration or attributes produced either copy, so an LF copy of a contract
committed with CRLF is no drift either, where before any byte difference was. A lone carriage return is still drift,
and the settings file is still compared by its parsed `hooks` value.

Guard test:

- `ANTI-REGRESSION: drift ignores CRLF line endings from Git's checkout and still names every content change` in `scripts/lib/workflow-pin.test.mjs`

## L17

PR / Card: #1058

On card #1058, the owner approved that the coordinated delivery lane and the workflow pin check work on
Windows the same as on Linux for a Claude Code job. Windows has no user IDs, file modes or execute bit, so those checks
are skipped there; the lane, like the cap lock, keeps its folders inside the user profile, and the job proof finds
`claude.exe` by name under the job terminal. Codex and every other platform stay refused. A Windows job's resume reads its workflow
version from its `fabraik.workflow` label alone, as the resume of a shell Herdr restored on Linux does, because Herdr's
Windows wrapper hides the launch marks.

Guard test:

- `ANTI-REGRESSION: on Windows the delivery lane refuses a lane folder outside the user profile` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: on Windows the delivery state folder is refused outside the user profile` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: on Windows delivery refuses a process chain with no claude.exe under the job terminal` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: on Windows the coordinated merge watch refuses a state folder outside the user profile` in `scripts/lib/merge-watch.test.mjs`
- `ANTI-REGRESSION: on Windows the workflow snapshot accepts a regular file for an executable entry and still refuses changed bytes or another kind` in `scripts/lib/workflow-pin.test.mjs`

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

## L19

PR / Card: #1131

On card #1131 the owner approved clearing only the reviewer part of `check` for sign-off pull request
readiness and merge when fetched `main` enables Greptile. `node scripts/board.mjs --waits` judges it from the saved
write-up: an add-on review line settled with zero deferred findings and three zero Greptile counts, matching visible
fallback and owner-skip declarations, and one full `Reviewed commit:` naming the checked head. The guard reads none of
that, except that a Herdr job's ready and merge need the `Reviewed commit:` line of the saved write-up and the published
body to name the head. Reviewers verify the failed Claude Code dispatch, the fresh independent Codex verdict and the
owner's scoped skip. The direct squash route retains the reviewer hold. Applicable security review, owner authorization
and sign-off, required checks, screenshots and owner holds still apply.

Guard test:

- `ANTI-REGRESSION: board waits accepts current saved sign-off fallback for pull request delivery` in `scripts/lib/board-cli.test.mjs` (pins the saved write-up's fallback at `board waits`)
- `967 a Herdr publication needs the head its review named` in `scripts/lib/unsafe-git.test.mjs` (pins the published body and head)

## L20

PR / Card: #1108

Card #1108 allows the next coordinated delivery and a named update that replaces or removes an
installed delivery-lane contract to archive a receipt after verifying the exact merged or closed pull request,
the previous holder's exit and the watcher record's absence. Both check the receipt's identity and bytes again
before moving it to a private archive beside the active path. Live holders, unsafe records and uncertain state
still hold delivery and update. Delivery retains its exact unqueued draft recovery and queued wait. A lane-changing
update still refuses any open pull request, readiness record or watcher record.

Guard test:

- `1108 delivery archives only finished receipts without a running holder` in `scripts/lib/delivery-lane-contract.test.mjs`
- `1108 lane-changing update archives only finished receipts without a running holder` in `scripts/lib/fabraik-installation.test.mjs`

## L21

PR / Card: #1147

On card #1147 the owner approved clearing only the reviewer part of `check` for sign-off pull request
readiness and merge when validated fetched `main` settings leave Greptile off. `node scripts/board.mjs --waits` judges
it from the saved write-up: the visible, settled six-field review line, one matching visible Claude Code outage
declaration and one visible full `Reviewed commit:` naming the current checked head, with zero `Greptile review:`
declarations. The guard reads none of that, except that a Herdr job's ready and merge need the `Reviewed commit:` line of
the saved write-up and the published body to name the head. Reviewers verify the failed dispatch and the fresh
independent Codex verdict. The direct squash route retains the reviewer hold. Applicable security review, owner
authorization and sign-off, required checks, screenshots and owner holds still apply.

Guard test:

- `ANTI-REGRESSION: board waits accepts current saved sign-off fallback for pull request delivery` in `scripts/lib/board-cli.test.mjs` (pins the saved write-up's fallback at `board waits`)
- `967 a Herdr publication needs the head its review named` in `scripts/lib/unsafe-git.test.mjs` (pins the published body and head)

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

## L23

PR / Card: #1117

On card #1117 the owner approved that, in a repository other than the canonical one, an upstream
finding, which **Repair** in [the review reference](skills/resume/references/review-and-push.md) defines, holds no
merge once its card is on the canonical repository's board, where before it held `check` on every route as a true
finding left unfixed. These loosen sentences, not a guard: no count of the review line includes that finding, and `board waits` reads the line as before. A finding whose file would harm the repository once merged, one in a shared file that
differs from the release and one whose card is not on that board still hold as before.

Guard test:

- `ANTI-REGRESSION: a failed check, an untested check, a missing, duplicated, incomplete or unsettled review line, or a declared review route holds finished work under check` in `scripts/lib/merge-evidence.test.mjs` (pin only the unchanged judge)
- `ANTI-REGRESSION: a Not done section other than Nothing holds under beyond-card` in `scripts/lib/merge-evidence.test.mjs` (pin only the unchanged judge)
- Review cases: The sentences are checked in the review recorded in card #1117's pull request against one held and one let-through case. Let through: card #1110's shape, a released reader that accepts a record naming another address only when another service answers wrongly. Held: a released guard that refuses the repository's valid delivery under its current settings.

## L24

PR / Card: #1182

On card #1182 the owner approved removing only the exact stock workflow guide row from
`docs/README.md` when a verified update retires the guides. An edited or ambiguous candidate stops before writes;
other customer content remains outside that allowance.

Guard test:

- `update refuses unsafe workflow guide removal without writing` in `scripts/lib/fabraik-installation.test.mjs`

## L25

PR / Card: #1201

On card #1201 the owner approved that a pre-approved run session publishes in any ordinary shape, where
before the guard judged the session's claim, the `waitForOwner` level, every wait reason, the open pull request queue,
auto-merge state, required checks and the form of each command. The guard refuses a run session's push, `gh pr create`,
ready or merge only for work acting on another repository or checkout (`GH_REPO` or `GH_HOST` set, `-R` or `--repo` on
a merge, `gh` acting on another repository, a `cd` or `-C` into another checkout, a HEAD that is not its own `job/<n>`
branch, `remote.origin.pushurl` or `remote.origin.push` set), for a push naming anything but `origin` and its own branch
(a `+` refspec, `--all`, `--mirror`, `--delete`, `-d` or `--prune`), and for a ready, merge or direct push while its
card carries `show-me-first` or its labels cannot be read. A draft, `gh pr create` in any form, ready, merge,
auto-merge, `--force-with-lease` to its own branch and a chain of these pass; taking a pull request back to draft is
always admitted.

Guard test:

- `a run or Herdr job publishes, readies and merges its own pull request in any ordinary shape, chained commands included` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a run or Herdr job acts only in its origin repository, a cd in the chain included` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)
- `ANTI-REGRESSION: a run or Herdr job pushes only its own branch to origin` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)
- `ANTI-REGRESSION: a run or Herdr job pushes its own branch with a lease, and refuses a plain force or a forced refspec` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)
- `ANTI-REGRESSION: a run or Herdr job marks ready and merges nothing while its card carries show-me-first` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)

## L26

PR / Card: #1201

On card #1201 the owner approved that a run job may ready or merge another pull request in its own
repository, whatever branch it comes from or goes into, where before it readied or merged only its own job's pull
request. The card's own `show-me-first` hold and every refusal of L25 still apply.

Guard test:

- `a run job may ready or merge another pull request in its own repository` in `scripts/lib/unsafe-git.test.mjs`

## L27

PR / Card: #1201

On card #1201 the owner approved that the git guard reads only plainly written commands, as guarantee 1
defines an accident-catcher. It does not read a command inside a substitution or behind a shell wrapper such as `time`;
a quoted, escaped, variable or substituted command word, option, key or path; a hooks-path override carried by the
environment; a backslash-newline or an escaped separator inside a command; a marker clear written through `env`, a
`gh api` field, a body file, `--input` or a GraphQL query; or a bundled short flag such as `git push -fq`. Each of
those spellings is a known limit, listed in the one comment at the head of `scripts/lib/unsafe-git.mjs`, and is no
finding. The plain form of every keep-list rule is still refused.

Guard test:

- `a hidden spelling is no longer parsed, and the plain form of the same rule is still refused` in `scripts/lib/unsafe-git.test.mjs`

## L28

PR / Card: #1201

On card #1201 the owner approved that a push runs lint only, where before the pre-push hook also ran the
script suite and refused a push whose suite failed. The required `test` check on GitHub runs the suite before a merge.

Guard test:

- `pre-push invokes installed lint exactly once, and no script suite, from the resolved root` in `scripts/lib/prepush.test.mjs`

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

## L33

PR / Card: #1201

On card #1201 the owner approved deleting the tests that failed only when instruction text was reworded
and the test that pinned the permission allow list entry by entry. A reworded instruction, or a permission rule added to
the allow list, no longer fails a script test, and no test observes that absence: the final-tree review judges both.

Guard test:

- `every seat that plans, designs, builds or reviews code names the coding standards` in `scripts/lib/workflow-contract.test.mjs`
- `skill copies are byte-identical to their sources and no skill is a symlink` in `scripts/lib/workflow-contract.test.mjs`
- `the Claude hook set includes only the approved guards, menu and dispatch recorder` in `scripts/lib/settings-policy.test.mjs`

## L34

PR / Card: #1201

On card #1201 the owner approved removing the hook check a session ran before intake, which ran
`git commit --no-verify --dry-run`, and the push probe a pre-approved run ran, with every instruction that required or
branched on their results. A session whose runtime has not loaded or trusted the hooks is no longer told so at its
start; [the enforcement guide](../workflow/AI-WORKFLOW-enforcement.md#failure-modes) names that limit.

Guard test:

- `the resume skill and run references name the retained launcher command and fixed prompts` in `scripts/lib/pre-approved-run.test.mjs` (pins what the run references keep)

## L35

PR / Card: #946

On card #946 the owner approved that the closeout helper removes a merged job's worktree with a forced
`git worktree remove --force`, which the git guard refuses when run directly (`src/scripts/lib/unsafe-git.mjs`), so
that the job's untracked, ignored and uncommitted tracked files no longer retain it. The helper derives merged proof from the closed issue, the clone's origin and fetched
main. It requires one verified merged pull request whose delivered head matches the original targets, or a proved direct push
closing the card. It checks published receipts before removing the worktree. A forced removal requires a readable
Linux mount table, no live holder, no mount, no other registered worktree at or below the target and no unsafe
ignored link. It rechecks the exact target and HEAD before removal. Unavailable or changed proof keeps the
targets. Where Herdr proof applies, see [the verified wake](skills/resume/references/herdr-lead.md#a-merged-job)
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

## L37

PR / Card: #1285

On card #1285 the owner approved that a home job readies and merges its project's pull request from
the home. A home
session may run `gh pr ready --repo github.com/<owner/name> <pr>` and `gh pr ready --undo --repo
github.com/<owner/name> <pr>` only where a job worktree under the home's `worktrees/<project>/<job>` or
`projects/<project>/.claude/worktrees/<job>`, on a `job/<n>` branch, has `<owner/name>` as its origin, and `gh pr merge
--squash --delete-branch --match-head-commit <full commit> --repo github.com/<owner/name> <pr>` only where such a
worktree's HEAD is that commit. The `github.com/` host keeps the GitHub CLI on github.com whatever host it would default
to, so a bare `<owner/name>` stays refused. A job worktree here is a linked worktree of the clone at
`projects/<project>`. A pre-approved or Herdr session runs its publication checks in that worktree against the named
repository. `GH_REPO`, `GH_HOST`, a pull request address and `--admin` stay refused. Known limit: an agent that
deliberately fakes a worktree can pass, as with every accident-catcher.

Guard test:

- `ANTI-REGRESSION: a home merge pinned to a home job worktree's HEAD in its origin repository is admitted, for an organisation-owned repository` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a home merge is refused for an unknown commit, another origin, a missing pin and the same number in another repository` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a home ready or undo is admitted only where a home job worktree has the named repository as its origin` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a pre-approved home merge still meets publishCheck in its home job worktree, and --admin is still refused` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: the real Claude hook admits a pinned home merge only for a linked job worktree of a home clone` in `scripts/lib/workflow-contract.test.mjs`
- `ANTI-REGRESSION: the real Codex hook admits a pinned home merge only for a linked job worktree of a home clone` in `scripts/lib/workflow-contract.test.mjs`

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

## L39

PR / Card: #1293

On card #1293 the owner approved, as its acceptance criterion that a verified Antigravity-hosted Claude
review meets the cross-family review gate, clearing only the reviewer part of `check` on a declaration that a fresh
Claude-family review completed on Antigravity after Claude Code reported a usage limit, a login failure or a service
interruption. The judgement reads the same settled review line, slot, visibility, invisible-character and details
checks as the Codex primary fallback of L12, L19 and L21, and accepts the declaration
only where validated settings for fetched `main` or the merge's first parent authorize cross-family review in both
runtimes and name its admitted model, which the declaration must match. Without that authorization, or with another
model, it holds `check`. It
clears that hold for routine `code` tier work, for both sign-off forms those entries admit, and for a sign-off review
after a distinct primary round and at least one settled Greptile round, with the declaration alone and no `Greptile review:`
line; the visible sign-off review lines must match between saved and published copies. It never clears `sign-off` or
`show-me-first`. Reviewers verify the failed Claude Code dispatch and the Antigravity verdict. Applicable
security review, owner authorization and sign-off, required checks, screenshots and owner holds still apply.

Guard test:

- `ANTI-REGRESSION: an Antigravity Claude fallback clears only the routine review hold and only for the model fetched main names` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: Antigravity sign-off with a completed external review requires a primary round` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: Antigravity sign-off with a completed external review requires matching saved and published forms` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: board waits accepts current saved sign-off fallback for pull request delivery` in `scripts/lib/board-cli.test.mjs`
- `ANTI-REGRESSION: owner queue judges saved sign-off fallback against fetched settings and its job head` in `scripts/lib/owner-queue.test.mjs`
- `ANTI-REGRESSION: merge report leaves unprovable sign-off fallback unread` in `scripts/lib/owner-queue.test.mjs`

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

## L44

PR / Card: #1311

On card #1311 the owner approved running paired reviews on native Windows and dropping local
operating-system account hardening for non-credential workflow worklogs and scratch on a one-developer workstation
or isolated continuous integration runner. A repository may require stricter controls in its own agent instructions.
The runner still reserves the attempt exclusively, requires physical paths inside the checkout, freezes inputs, and
keeps each seat's artifacts from its peer. Product security, credential custody and owner-only credential files still
apply, and untrusted forks stay off self-hosted runners.
The native Windows installed test also verifies a shipped Codex
launch and refuses a real directory junction.

Guard test:

- `review pair command: Windows selection runs a Codex npm shim through Node` in `scripts/lib/review-pair.test.mjs`
- `review pair command: accepts writable POSIX ancestors` in `scripts/lib/review-pair.test.mjs`
- `review pair command: accepts physical POSIX attempt and seat directories despite owner or mode metadata` in `scripts/lib/review-pair.test.mjs`
- `review pair command: refuses an attempt folder another run creates after the existence check` in `scripts/lib/review-pair.test.mjs`
- `review pair command: refuses an attempt or seat redirected after creation` in `scripts/lib/review-pair.test.mjs`

## L45

PR / Card: #1022, #1124

On card #1022 the owner approved removing private identities and adopter names from tracked test
data before publication. The shared-file name test no longer carries those exact literals. The standing ban on
consumer, owner and repository-specific names in shared files still applies. The private audit markers are
checked against the tracked tree for this card and the final publication scan belongs to #1124.

Guard test:

- None recorded

## L46

PR / Card: #95

On card #95 the owner approved clearing only the reviewer part of `check` on a declaration that a fresh
independent Claude Code primary completed the review of a Claude-built job's frozen final tree after Codex reported
a usage limit, a login failure or a service interruption:
`Primary review fallback: completed=claude-code unavailable=codex cause=<quota|login|service> evidence=<observation>`.
The judgement reads the same settled review line, slot, visibility, plain-start, invisible-character, comment and
details checks as the Codex primary fallback of L12, L19 and L21. It clears that
hold for routine `code` tier work and for both sign-off forms those entries admit, never the completed-external form.
It holds `check` for any other pairing of families, an unknown cause, evidence that is empty or opens with no
visible letter or number, control or format characters, a declaration split by comment markup, and a declaration
that differs between the saved write-up and the published body. The judgement checks only the shape of this
account-controlled declaration and cannot tell which family built the job. Reviewers verify the failed Codex
dispatch, the building family and the Claude Code verdict. It never clears `sign-off` or `show-me-first`.
Applicable security review, owner authorization and sign-off, required checks, screenshots and owner holds still
apply.

Guard test:

- `ANTI-REGRESSION: an evidenced Claude Code fallback for a Codex outage clears only the routine review hold` in `scripts/lib/merge-evidence.test.mjs`

## L47

PR / Card: #80, #108

On card #80 the owner approved that the Coordinator's root update advances local `main` past a pinned
Claude Code job on Linux once that job is settled, where before any live job using the root's worktree or retained
with a pin held the root. Settled means the job's recorded launch mark equals the canonical store copy of its workflow
version and the environment of its live process names that copy, its version declares settled root advance, it has a
registered worktree in the root's inventory, and every live process of the job runs inside that worktree. The job's own
`<folder>-job-<card>-wait` terminal, a child of the settled job running `sleep`, no longer holds the root; a
same-parent `-wait` terminal running other work still does. A Codex job, a label-only record and a job on macOS still
hold, with the reason `settled root updates are verified only on Linux and Windows in this release` on macOS (owner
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
- `coordinator home: follow-main advances past a settled enrolled-project job on a non-contract change` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: follow-main holds on an enrollment or home coordinator-contract change` in `scripts/lib/coordinator.test.mjs`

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

- `ANTI-REGRESSION: coordinator sweep retires past a live orphan held only in another local space` in `scripts/lib/coordinator-sweep.test.mjs`
- `ANTI-REGRESSION: coordinator sweep holds on a live orphan that could still belong to the job` in `scripts/lib/coordinator-sweep.test.mjs`
- `ANTI-REGRESSION: coordinator home: sweep holds when the job parent has a missing parent` in `scripts/lib/coordinator-sweep.test.mjs`
- `ANTI-REGRESSION: coordinator sweep skips finished orphan ancestry without admitting live descendants` in `scripts/lib/coordinator-sweep.test.mjs`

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

- `ANTI-REGRESSION: a non-dumpable child of the root's own settled job holds main with its PID, stage and errno` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: a home with a registered job worktree holds on an enrolled-project job's non-dumpable child` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: a non-dumpable child whose parent works outside the job's worktree leaves the home unavailable` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: a Chromium sandbox folder whose parent works outside the job's worktree leaves the home unavailable` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: a /proc folder that is not Chromium's sandbox form stays unavailable with its terminal, PID, stage and errno` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: a /proc fdinfo path with a suffix is not Chromium's sandbox form and stays unavailable with its terminal, PID, stage and errno` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: a /proc fdinfo path under another folder is not Chromium's sandbox form and stays unavailable with its terminal, PID, stage and errno` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: a job terminal whose working folder becomes unreadable between samples is refused at working directories, never as a sandbox form` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: an enrolled-project job's child whose working folder fails with another error code stays unavailable with its terminal, PID, stage and errno` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: a sandboxed member whose parent is outside the terminal's observed tree leaves the home unavailable` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: coordinator home: a Chromium renderer under a sandboxed zygote whose parent works outside the job's worktree leaves the home unavailable` in `scripts/lib/coordinator.test.mjs`
- `coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a Chromium sandbox child` in `scripts/lib/coordinator.test.mjs`
- `coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a non-dumpable child` in `scripts/lib/coordinator.test.mjs`
- `coordinator home: follow-main advances past an enrolled-project job whose verified chain holds a Chromium renderer under its sandboxed zygote` in `scripts/lib/coordinator.test.mjs`

## L51

PR / Card: PR #211

A push to `main` whose every change is a Tier 2 settings change, in Fabraik the settings file, a
setting-only change of Fabraik's own seats or both and, in an adopter, the settings file with exactly the seats its
settings render, may skip the pull request through the administrator bypass; Fabraik's push gate admits nothing else
to `main`, each push gate admits the settings file only when the tier rule in `scripts/lib/runtimes.mjs` marks every
changed key Tier 2, a job never delivers it, and an agent runs the save only after the owner's yes to that exact batch.
The Antigravity guard answers such a save with `force_ask`, which asks and never approves.

Guard test:

- `ANTI-REGRESSION` tests in `scripts/lib/lane-settings.test.mjs`, `scripts/lib/lane-fabraik.test.mjs`, `scripts/lib/settings-save.test.mjs` and `scripts/lib/workflow-contract.test.mjs` (titles not recorded)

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

- `307 refuses a launcher wrapper as the native Codex app-server` in `scripts/lib/coordinator.test.mjs`
- `307 refuses a changed native Codex executable generation` in `scripts/lib/coordinator.test.mjs`
- `307 admits only a native codex the openai-codex package records and only root can write` in `scripts/lib/coordinator.test.mjs`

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
- `307 resumes a Codex job whose replacement Herdr shows with no foreground on its proven process` in `scripts/lib/coordinator.test.mjs`
- `307 continues a stopped Home Codex job only on its proven process` in `scripts/lib/coordinator.test.mjs`
- `307 refuses to continue in place a stopped Codex job that Herdr shows with no foreground` in `scripts/lib/coordinator.test.mjs`
- `307 refuses to continue a stopped Codex job whose proven process changes before its stop label is cleared` in `scripts/lib/coordinator.test.mjs`
- `307 refuses a Codex process proof that returns no re-verifier` in `scripts/lib/coordinator.test.mjs`
- `307 keeps a Codex predecessor whose replacement's proven process changes before the predecessor is removed` in `scripts/lib/coordinator.test.mjs`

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

- `89 resumes a finished Home Codex job whose tab Herdr removed, in the job tab the start opens` in `scripts/lib/coordinator.test.mjs`
- `coordinator home: an enrolled Codex resume or continue refuses a moved Home, a foreign pin mark, a restored label naming another valid Home commit, a moved tab, another project or repository before any tab, label, send, kill, tracker or store change` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: 89 a Home Codex replacement in a tab its start opened is confirmed only on that tab` in `scripts/lib/coordinator.test.mjs`
- `ANTI-REGRESSION: 89 a Home Codex resume that finds its bound tab renamed or another job tab refuses before any claim, store or Herdr change` in `scripts/lib/coordinator.test.mjs`

## L55

PR / Card: #351

On card #351 the owner approved that the required `test` check passes a ready pull request or merge group
targeting `main` that the lane engine judges route `inert` with `tree:lint:docs` as its only check, where before
every such change ran every shard. The engine, `src/scripts/lane.mjs` and `src/scripts/lib/`, comes through `git archive` from the fetched `main` commit and reads its
lane policy from that same commit, and the verdict must bind that commit and the tested commit, as [Which suites run
where](../docs/TESTING-STRATEGY.md#6-which-suites-run-where) says. A fast pass for any other route, any other base, an
engine or policy taken from the candidate or an unmerged group, or a verdict on another tree is a finding. A candidate
that edits `.github/workflows/tests.yml` still runs its own copy, as GitHub runs every `pull_request` and `merge_group`
workflow; this entry neither opens nor closes that route.

Guard test:

- `ANTI-REGRESSION: the inert fast path runs main's lane engine and reports inert only for a verdict that binds the pinned commits` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: the required test check passes the inert fast path only when docs_check succeeded and every shard was skipped` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: no suite job or suite step masks a failure with continue-on-error` in `scripts/lib/ci-gate.test.mjs`

## L56

PR / Card: #168

On card #168 the owner approved clearing only the reviewer part of `check` on a primary fallback
declaration whose cause is `owner-approved`, where before only `quota`, `login` and `service` cleared it. It covers a
primary that could not review for a cause outside those outages, after the owner approved the stand-in. The line,
completing seats, tiers, sign-off forms, Antigravity model rule, visibility and matching checks are those of
L12, L19, L21, L39 and L46. The judgement checks only the shape of this
account-controlled declaration: it cannot tell whether the owner approved. The stand-in verifies the refusal and the
approval from the private record the job gives it. Any other cause holds `check`. It never clears `sign-off` or
`show-me-first`, and every other hold still applies.

Guard test:

- `ANTI-REGRESSION: an owner-approved reviewer fallback clears only the routine review hold` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: board waits accepts current saved sign-off fallback for pull request delivery` in `scripts/lib/board-cli.test.mjs`

## L57

PR / Card: #393

On card #393 the owner approved that his approval of a Herdr job's deferred findings follows a rebase,
where before it covered only the commit he was shown. The verdict and the guard accept it only where the approval names
the pull request being judged, GitHub's timeline shows the approved commit was that pull request's head just before a
force push, and git lists the same paths, modes and blobs before and after for the change at both commits, each from its
one merge base with fetched `main`. The deferred count and review fingerprint must still match both bodies. Any file
`main` also changed, a resolved conflict, an added or dropped byte, another pull request, an approval that names no pull
request or a missing proof holds or refuses. Nothing the job writes is read as a pointer. The timeline does not show who
pushed. This grants no carry of a
settings approval and no other merge permission.

Guard test:

- `ANTI-REGRESSION: an owner's deferral approval follows a rebase only where git shows the identical change` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: an owner's deferral approval counts only for the pull request it names` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: a Herdr merge accepts a carried deferral approval only for the identical change in the same pull request` in `scripts/lib/unsafe-git.test.mjs`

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

- `ANTI-REGRESSION: a settings pick records the approval only from the owner's panel` in `scripts/lib/herdr-queue.test.mjs`

## L59

PR / Card: #419

On card #419 the owner approved that the required `test` check passes a change made only of release notes
without any shard job, where before such a change ran every suite: both quality shards, which run `npm run lint`, the
site type check and the script suite, and the six installed shards are skipped, as on `suites=inert`. `reach` reports
`suites=notes` only where the lane engine and policy on fetched `main` judge the change route `release-notes`, bound to
main and the tested commit with every kind prose, and every path over the engine's own commit range is exactly
a stable release note, `docs/releases/v<major>.<minor>.<patch>.md`, in that case, with no subfolder and no prerelease suffix.
`docs_check` then runs the documentation lint and the
release builder on each note added or edited over that same range, excusing only a note whose copies at the range's base
and at the tested commit the builder both refuses as the older prose format, as item 1 of the [release-notes refusal list](../docs/INSTALL-RELEASE-REFERENCE.md#release-notes-template) defines it; any other refusal, and an unreadable base or diff, fails it. The workflow file itself still
comes from the candidate, so a change to it is held by the sign-off review. Every other change keeps the rules it had.

Guard test:

- `ANTI-REGRESSION: the lane step reports notes only for a release-notes verdict on main whose every changed path is a Markdown note` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: docs_check trial-builds each release note the change adds or edits and excuses only a note its base also refuses for the older format` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: docs_check refuses a note edited out of the older format that does not build` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: docs_check refuses an older note converted to front matter whose --- lines carry trailing spaces` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: docs_check refuses an older note converted to front matter whose opener carries a language label` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: docs_check refuses a front-matter note edited back to the older prose format` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: docs_check excuses an older note edited to hold a --- rule` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: docs_check excuses an older note edited to open with a rule of four or more hyphens` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: the required test check passes the notes route only when docs_check succeeded and every shard was skipped` in `scripts/lib/ci-gate.test.mjs`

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

## L62

PR / Card: #406

On card #406 the owner approved clearing only the reviewer part of `check` on a primary fallback
declaration whose cause is `setting-approved`, where before only `quota`, `login`, `service` and `owner-approved`
cleared it. It clears only on the native `completed=claude-code unavailable=codex` line, the Claude Code stand-in for a
refused Codex reviewer, only at the `code` tier, and only where the policy the judgement reads holds
`autoReviewFallback: true` with `crossFamilyReview: true` and both runtimes. That policy is the repository's fetched
`main`, and the merge parent's for the merge report. A Home job's stand-in always holds `check`, whatever the Home's or
its clone's policy says. The line, visibility and matching checks are those of the loosenings L56
names, plus L56. The judgement checks only the declaration's shape, direction and the setting: it cannot
tell whether the refusal was a reviewer-charter update. The stand-in verifies the refusal, the pinned setting and the
diff path list from the record the job gives it. Turning the key on is a Tier 3 settings change. It never clears
`sign-off` or `show-me-first`, and every other hold still applies.

Guard test:

- `ANTI-REGRESSION: a setting-approved reviewer fallback clears the routine review hold only when the autoReviewFallback option is on` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: a setting-approved fallback clears the review hold only for a Claude Code stand-in for a refused Codex reviewer` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: board waits merges a setting-approved stand-in only where fetched main authorizes autoReviewFallback` in `scripts/lib/board-cli.test.mjs`
- `ANTI-REGRESSION: board waits holds a Home job's setting-approved stand-in under check even where the Home authorizes autoReviewFallback` in `scripts/lib/board-cli.test.mjs`
- `ANTI-REGRESSION: owner queue and merge report judge a setting-approved stand-in by the settings they read` in `scripts/lib/owner-queue.test.mjs`
- `ANTI-REGRESSION: a Home job's setting-approved stand-in holds check whatever the Home's or the clone's policy says` in `scripts/lib/owner-queue.test.mjs`

## L63

PR / Card: #434

On card #434 the owner approved that the Herdr direct Codex reviewer's shell check admits an effective
`shell_environment_policy.set` holding exactly `npm_config_ignore_scripts = "true"`, beside the absent and empty `set` it
admitted before, so a Home whose Codex configuration turns npm install scripts off keeps its direct reviewer. The variable
only stops npm running lifecycle scripts, such as `prepare`, in the reviewer's shell; `inherit` stays `none`, and any
other key, value or spelling is still refused.

Guard test:

- `434 ANTI-REGRESSION: the direct reviewer admits an effective shell policy whose only set is npm_config_ignore_scripts = "true", and refuses any other set` in `scripts/lib/review-pair.test.mjs`

## L64

PR / Card: #464

On card #464 the owner approved that the home's Chief may answer an ordinary single- or multi-tab job
checkpoint of a listed kind (`B plan`, `B repair`, `B test list`, `B doc align`, `B scope`) beside the exact `B extra pass`
template, where before it answered only three fixed templates. A Chief answer carries a rationale of 1 to 300 printable
characters, is recorded with every tab's options, choice and rationale within 2048 bytes, and takes one attempt for each ask
in a window; a job's ordinary decisions are capped at 10 per window, counted per question by repository and card, and the
one-extra-pass limit stays. The delegation boundary mechanically refuses to Chief every runtime permission or plan prompt,
every owner approval, marker and delivery option, and every mixed menu. The kind is a routing hint only. The meaning-level
doors (money, external accounts and repositories, releases and deploys, the owner's direction) rest on Chief's charter,
which refuses ambiguity, and on the job rule that a Chief answer never authorises a Class-A action; no word scanner reads
a question. Known limits: Chief is trusted with full local shell access and is fallible, and job-authored content is
untrusted; owner-only approval is a workflow guarantee within the supported delegation routes (`answer-menu`,
`delegate check` and the job's hook), not authenticated human identity, so Chief's shell rewriting the queue's files,
running an approval writer or answering outside those routes is not refused.

Guard test:

- `ANTI-REGRESSION: the relay and the job's hook take Chief's answer to an ordinary single- or multi-tab job checkpoint of a listed kind and audit every tab's options with descriptions, its choice and Chief's rationale` in `scripts/lib/herdr-queue.test.mjs`
- `ANTI-REGRESSION: a declared kind never makes a question Chief's: a permission or plan ask, a Coordinator ask, an owner approval, the marker answer, a delivery option on a Claude or Codex held menu, a mixed menu, a free-text answer, an unread checkout, a credential or control character and a purchase choice offering an owner-only option stay waiting for the owner at forwarding, relay and hook` in `scripts/lib/herdr-queue.test.mjs`
- `a Chief answer without a rationale, or whose decision record with option descriptions would pass the audit line limit, is refused and the ask stays with the owner` in `scripts/lib/herdr-queue.test.mjs`
- `the delegation audit reads legacy checkpoint lines for the digest and the extra pass` in `scripts/lib/herdr-queue.test.mjs`
- `ANTI-REGRESSION: Chief's ordinary decisions are capped at 10 per job per window at forwarding and relay, counted per question by repository and card, one attempt per ask, a withdrawal excluded, an uncertain delivery counted, extra passes of both shapes left out, and a new window starting at zero` in `scripts/lib/herdr-queue.test.mjs`
- `ANTI-REGRESSION: a Codex job's hook sets aside Chief's answer to a held menu that offers Yes, deliver on any tab` in `scripts/lib/owner-menu.test.mjs`
- `ANTI-REGRESSION: a job's hook takes Chief's multi-tab answer only where its audit line matches the checked ask and answer, marks every tab as Chief's, and sets aside a mismatched line` in `scripts/lib/owner-menu.test.mjs`
- `ANTI-REGRESSION: a job's hook sets aside a Chief answer that would take its job past 10 decisions in the window` in `scripts/lib/owner-menu.test.mjs`

## L65

PR / Card: #486

On card #486 the owner approved that his recorded approval of a Herdr job's deferred findings also clears the `check` hold of each `Failed:` or `Untested:` line the write-up discloses, where before any such line other than `none` held `check` whatever he approved. The approval's review fingerprint covers those lines as written, so a later change to a disclosed line, a finding or the deferred count holds `check` and the guard refuses the merge or queue submission until he approves again; a body disclosing nothing keeps the fingerprint it had. A blank line, one an HTML comment changes, one after a line break other than a line feed and `Untested: run-before-merge` are never cleared by it, and the guard refuses a Herdr merge whose bodies disclose a line but defer no finding, whose deferring body lacks either line or leaves one blank, or which still reads `run-before-merge`. A value counts as blank only where it holds no letter, number, punctuation or symbol, so one made only of characters Unicode classes so but which display as blank, such as U+3164 or U+2800, is cleared as written; the owner accepted that limit. The job writes the question he answers, and nothing checks that it copies every disclosed line; an omission is a review finding. A deferral approval still needs at least one deferred finding, L67 bounds the approval of a review that defers nothing, and a job still never records either. An edit on the same head after the guard's last read before native enqueue is not judged again, since GitHub's enqueue pins the head and not the body; the job edits no body while its delivery runs and withdraws a queued entry before any body edit.

Guard test:

- `ANTI-REGRESSION: an owner's deferral approval clears disclosed Failed and Untested lines only where its fingerprint covers them` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: a Herdr merge of owner-deferred findings needs the owner's approval of that review at HEAD` in `scripts/lib/unsafe-git.test.mjs`

## L66

PR / Card: #509, PR #537

The name scan in `scripts/lib/repo-invariants.test.mjs` admits the exact lowercase phrase `supabase test db` in every shared file, so the shared run-log tools can recognise and name that supported pgTAP command, where before it refused the product name in any form. Every other spelling of the name, a `supabase/` path and the bare word stay refused. The owner decided this on card #509.

Guard test:

- `the name scan admits the supabase test db command and no other spelling of the product name` in `scripts/lib/repo-invariants.test.mjs`

## L67

PR / Card: #522

On card #522 the owner approved that his one recorded approval of a Herdr job's disclosed testing gaps clears the `check` hold of each `Failed:` or `Untested:` line the write-up discloses where its review defers nothing, where before only an approval of at least one deferred finding cleared them. The approval is the `fabraik/owner-deferral` status `Owner accepted disclosed testing gaps at review <64 hex>` on HEAD, naming the pull request and the review fingerprint of L65, and it covers only that exact head: a rebase never carries it, unlike a deferral's, and a change to a disclosed line or to text from `## Review` down needs a fresh answer. The writer `node scripts/owner-queue.mjs approve-deferral --kind=testing-gaps --shown=<question text>` refuses a body that does not qualify, and a question whose disclosed lines differ from the body's, each listed once in body order. A body qualifies only where its raw lines beginning `Review:`, `Failed:` or `Untested:`, split at every line break, fenced code and HTML comments included, equal the guard's reading line for line, with one valid review line first in its `## Review` section, `rounds` at least 1 and `deferred` 0, both labels present, no blank disclosed value and no unclosed HTML comment. The guard now refuses every Herdr merge whose bodies defer nothing where such a raw line differs from its reading, naming the line's label and number but never its text until the job rewrites it, or which lack one valid review line in the Review section with `rounds` at least 1 and `deferred` 0, and refuses a merge of a body whose disclosures were all cleared after the approval, so a clear body reads the HEAD status once. A write-up with a raw line carrying `Primary review fallback:` or the Greptile owner skip anywhere, comments and fenced code included, at any tier, is never covered, which the owner accepted: that job clears its gaps or the owner merges by hand, and no review policy is read by the writer, the verdict or the guard on this route. The owner accepted three limits: (a) "unreadable" and "unbalanced" in the card mean the guard's own reading of the Review line; (b) his approval covers the plain text the Queue panel shows him, not how GitHub draws Markdown or HTML; (c) a body whose plain and parsed label lines differ has no approval route until the job rewrites the conflicting line. The Queue panel pick `Merge and accept these testing gaps` and the coordinator's relay of his own message record it, each passing the whole question drawn as `--shown`, from a question that offers no `Yes, deliver`; the guard refuses a job's own plainly written attempt with `a Herdr job never approves its own deferred findings: the owner does` and the Queue panel a job's own pick with `a Herdr job never approves its own testing gaps: the owner does`; Chief and the job itself never answer it. An edit on the same head after the guard's last read before native enqueue is not judged again, as L65 states.

Guard test:

- `ANTI-REGRESSION: an owner's approval of a zero-deferred review clears its disclosed Failed and Untested lines only where it covers that pull request, head and review` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: testing gaps are never approvable where a raw Review, Failed or Untested line differs from the guard's reading of the write-up` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: testing gaps are never approvable where any raw line of the write-up carries a primary-review fallback or the Greptile owner skip, at any tier` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: a Herdr merge of a zero-deferred review needs a valid Review block and the owner's approval of its disclosed Failed and Untested lines at HEAD` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a Herdr job never writes its own deferral approval in its plain forms` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a Herdr merge of testing gaps refuses an unclosed comment, a label line read differently or an owner skip even under a zero-count approval` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a Herdr merge of testing gaps refuses a published Untested line that the approval of the saved write-up does not cover` in `scripts/lib/unsafe-git.test.mjs`
- `213 board --waits --herdr merges a card whose only hold is owner-accepted testing gaps` in `scripts/lib/board-cli.test.mjs`
- `ANTI-REGRESSION: approve-deferral records a zero-deferred review's testing gaps only for the exact head, review, disclosed lines and kind shown` in `scripts/lib/owner-queue.test.mjs`
- `ANTI-REGRESSION: approve-deferral for testing gaps refuses an unclosed comment, a label line read differently or an owner skip, and accepts a Decision card that mirrors the disclosed lines` in `scripts/lib/owner-queue.test.mjs`
- `ANTI-REGRESSION: the owner's one pick to accept testing gaps records the approval for the commit and review shown before the job is answered` in `scripts/lib/herdr-queue.test.mjs`
- `ANTI-REGRESSION: the owner's pick to accept testing gaps records only the whole question that was drawn` in `scripts/lib/herdr-queue.test.mjs`
- `ANTI-REGRESSION: an approving pick from a question that also offers Yes, deliver records nothing and answers nothing` in `scripts/lib/herdr-queue.test.mjs`
- `ANTI-REGRESSION: a Home-root job's testing-gaps question records its product worktree, never the Home's` in `scripts/lib/owner-menu.test.mjs`

## L68

PR / Card: #532

On card #532 the owner approved that empty lines ending a saved write-up or published body no longer change the review fingerprint of L65, where before adding or removing one gave another fingerprint, so a body that differs from the approved one only in those lines keeps his approval and needs no fresh answer. Only lines that are empty once the body is split at each line feed, a carriage return before it read as part of the line ending, are ignored, and only after the last non-empty line. A change to any other line from `## Review` down, a space or tab ending a line, a last line holding only a space, a tab or a lone carriage return, a blank line added or removed before the last non-empty line, or a change to a disclosed `Failed:` or `Untested:` line still changes the fingerprint and needs a fresh answer, and the refusal of a line holding `]:` above `## Review` is unchanged. An approval recorded over a body that ended in no line ending or in more than one no longer matches and needs a fresh answer through the same routes.

Guard test:

- `ANTI-REGRESSION: a review fingerprint ignores the empty lines that end a saved write-up` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: a published body differing from the saved write-up only in its ending empty lines keeps the owner's approval` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: ending empty lines leave the fingerprint of a write-up disclosing Failed and Untested lines unchanged` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: a review fingerprint still changes for a space or tab ending a line, or a last line holding only a space, a tab or a lone carriage return` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: a review fingerprint still changes for a blank line added or removed inside Review` in `scripts/lib/merge-evidence.test.mjs`

## L69

PR / Card: Predates public history (60def4f)

`.claude/settings.json` lets `gh pr ready *`, `gh pr merge --auto --squash --delete-branch *` and
`gh pr merge --squash --delete-branch --match-head-commit *` run with no permission prompt. Only the keep-list refusals
of `scripts/lib/unsafe-git.mjs` bound them. In every session they refuse an `--admin` merge, even quoted or escaped, and a
ready or merge naming another repository by `-R`, `--repo`, `GH_REPO`, `GH_HOST` or a pull request URL, except the home
forms L37 admits. In a run session they also refuse the checkout and branch, the `show-me-first`
hold and, for a Herdr job, the pinned head. The unprompted worktree add refuses a quoted `-B` or `--force`. A spelling the guard does not read, as L27 says,
runs with no prompt.

Guard test:

- `ANTI-REGRESSION: an --admin merge is refused in every session` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)
- `ANTI-REGRESSION: a run or Herdr job marks ready and merges nothing while its card carries show-me-first` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)
