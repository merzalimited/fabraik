# Chief delegation

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

The owner can open a window in which the home's Chief answers a few bounded engineering checkpoints for the jobs of his
Herdr home. Delegation is off until he turns it on, and it settles only the Class-B checkpoint a Chief answer
names. Only [Claude Code review approvals](#claude-code-review-approvals) let Chief lift a merge hold. Chief never
releases the `show-me-first` marker, approves a settings change, answers a Class-A question or pushes anything.
Delegation works only on Linux.

**The two classes.**

- **Class A** is strictly human-only and never delegated: guards, hooks, permissions, rulesets, settings and secrets;
  money; external accounts, external repositories and real user data outside the job worktree; publishing releases or packages,
  and deploys; DNS; moving a card to `Ready`; destructive actions on unnamed targets; releasing `show-me-first`;
  `owner-directed` direction; deferrals and testing gaps outside the two exceptions below.
  A Class-A question stays untouched in the Queue until the owner confirms it directly.
- **Class B** is delegable to Chief only while a window is open: approving extra review or repair rounds, with at most two
  answers under `B extra pass` for a job; choosing the smallest design, a harmless dismissal or parking in plan review or at a
  Repair stop that [repair-stop.md](repair-stop.md) lets go to Chief; one trim under `B simplify` of work the card did not ask for; filing split or follow-up cards into
  `Backlog` only; and resolving internal engineering checkpoints strictly within the card's approved outcome, scope and
  reversibility, such as a plan, a repair, a test list, a documentation alignment or a scope choice. It also includes the
  two review approvals below.

Any ambiguous, unclassified or unreadable question is Class A.

## Job question headers

For a coordinated Claude Code or Codex job, choose the exact header for each tab even when delegation is off.
The Coordinator's own questions are exempt and always stay with the owner.

- For an ordinary Class-B checkpoint use `B plan`, `B repair`, `B scope`, `B test list`, `B doc align` or `B backlog`.
- For an extra round or a trim use one single-select tab alone, headed `B extra pass` or `B simplify`, with 2 to 4
  distinct options in any wording. Use `B extra pass` for every menu that offers one more review or repair round, but
  only where the whole menu is Class B.
- For a human-only question use `Owner`. A question about a reviewer stand-in is one. If any part of an ordinary menu
  needs a human-only decision, head every tab `Owner`, whatever else the menu offers. Keep
  [approval and marker questions](owner-answer.md#a-herdr-job) unchanged.

The hook restores approval choices before checking headers. It exempts only the tab that ends with an exact
`Approval covers` line or offers `Yes, deliver`, `Merge and defer these findings`, `Merge and accept these testing gaps`,
`Approve this settings change` or `I removed the marker`. To keep a mislabelled checkpoint from waiting on the owner,
the hook refuses the whole menu before it reaches the Inbox if any other tab fails. Correct the header or the menu's shape
using the hint and retry the native question.

## Who can answer

Passing the header check grants no authority. Code checks form, so Chief checks each question
against the approved card, its scope and its reversibility, and refuses what it cannot settle. The relay and the
job's hook take a Chief answer only if every tab qualifies. One `Owner` tab keeps the whole menu with the owner.
For [Claude Code review approvals](#claude-code-review-approvals) use the separate menu rules below. For all other
Class-B checkpoints the following conditions apply.

- Each tab is an ordinary Class-B checkpoint with 2 to 4 options and a single choice, or the whole menu is one
  `B extra pass` or `B simplify` tab of 2 to 4 options.
- No tab offers an owner-only choice listed above, and no line of its question ends on an approval line. The ask carries no
  version or version error.
- Only the question text may contain line feeds. No text of the ask holds a credential or any other control character, and
  its repository and worktree are read and plain.

The relay and hook refuse Chief's answer to runtime permission and plan prompts, marker and delivery options, mixed
Class-A and Class-B menus and every approval outside the two exceptions below. The meaning-level Class-A doors, money,
external accounts and repositories, publishing releases or packages, deploys, DNS, `Ready` promotion, and the owner's
direction, rest on Chief's charter, which refuses ambiguity, and on the job's rule below that a Chief answer never
authorises a Class-A action.

The residual limit: code cannot read the words of the question, so what a choice means lives in the job's text. Chief is
trusted but fallible, and everything a job writes into an ask is untrusted. Owner-only approval is a workflow guarantee
within the supported delegation routes (`answer-menu`, `delegate check` and the job's hook), not authenticated human
identity: Chief's own shell could rewrite the queue's files, run an approval writer or answer outside those routes. Chief's
charter, the rationale it gives, the morning digest and every guarded Class-A action staying guarded bound it. Code also
counts Chief's answers, not the rounds a job runs, and does not hold a filing to `Backlog`. Written rules, Chief's judgement
and later reviews are the only checks on these limits. If they miss one, the job goes ahead.

**The job's rules.** A job that asks a Class-B checkpoint, or acts on an answer marked as Chief's, follows these.

- A Class-A question is the owner's whatever header it carries.
- A Chief answer never authorises a Class-A action. The job takes the answer for its one checkpoint and, where the action
  needs the owner, asks the owner.
- Record each Chief answer in the worklog: each tab's header and choice, Chief's rationale and the `askId`.
- A Chief answer marks itself: on Claude Code each tab's value is `Chief, under Class-B delegation: <label>`, on Codex
  the answer starts `Chief answered a delegated Class-B checkpoint in Fabraik Queue:`. It answers that checkpoint only.
- A question Chief refuses or whose answer is set aside stays with the owner. Chief does not retry it.
- **`B extra pass`** is for one more converging pass past a cap, or for the smallest design with its one check, only while
  [repair-stop.md](repair-stop.md) allows it. The question names that one round. Only an answer that grants it buys that
  round, and exactly that one, whatever its label says; a decision to park, or an answer under any other header, buys none.
  The ledger's `extra` row cites the granting answer's `askId`; without one no other row cites, the round was not bought.
  A job gets two answers under this header in all windows together. Whatever Chief picks spends one, a decision to park
  included, as does an uncertain delivery or an answer the hook set aside, for the same ask in a later window too; a withdrawn
  one does not. A job here is its repository, worktree and card, so the same checkout reached through another path spelling,
  such as a symlink, counts as another job. A third is refused with `the job's 2 Chief extra-pass answers are spent: park the
  card or ask the owner`. It is not counted in the cap below.
- **`B simplify`** is for one trim at a Repair stop that needs no round outside its budget, only where
  [repair-stop.md](repair-stop.md) lets the strike go to Chief. A trim that needs such a round uses `B extra pass`
  instead. It spends one of that header's two answers and does not count as this one trim. The question names what is
  removed. The job never asks Chief for a trim under any other header. Chief refuses one that
  is not a pure removal keeping every acceptance criterion, required test, guard and product meaning. A sign-off card's
  trim is eligible; removing or loosening a guard is Class A. It buys no extra pass and resets no strike. Any other choice
  at that stop uses `B repair`, `B plan` or `B extra pass`, or `Owner` where [repair-stop.md](repair-stop.md) keeps it for him.
- **A dismissal** under `B repair` or `B plan` settles only that a finding is false or advisory under the Finding bar. A true
  finding is still fixed or takes the deferral route.
- **`B backlog`** files split cards for a card being parked, or follow-up cards, with Status `Backlog` and no other. It starts
  no new Repair stop scopes and resets no cap. A card that came from a split is split again only by the owner. Head a
  split proposal `B backlog` only where its choices are to file the split cards in `Backlog` and park this card, or to
  park it without filing. One that offers to go on building part of this card, or that splits a card that came from a
  split, uses `Owner`.

**Turning delegation on and off.** Only the owner's own message turns it on, and the Coordinator runs the command with
`--home "${HERDR_APP_HOME:-$HOME/.config/herdr-app}"`. That is `<dir>` below: the Herdr app config directory, never a
Fabraik Home repository checkout. Every `delegate` command and Chief's `answer-menu` refuse a home inside a Git checkout
or without an installed queue panel. A job never turns it on: the guard refuses a Herdr job's plain attempt with
`a Herdr job never turns on Chief delegation: the owner does`.

- `node .agents/herdr/fabraik-queue/queue.mjs delegate on <terminal> <until> --home <dir>` opens a window bound to the
  Chief process running in `<terminal>`, which must be live with a runtime running, not a shell. `<until>` is ISO 8601
  with an offset, in the future and at most 24 hours ahead. It prints `{"on":true,"window":<id>,"chief":...,"until":...}`.
  A window already open is closed first. Off Linux it refuses with `Chief delegation needs Linux, where the Chief process
  can be proved; delegation stays off`.
- `delegate off` closes the window at once and prints `{"on":false,"window":<id>,"closedAt":<iso>}`. `delegate status`
  prints `{"on":true,...}`, or `{"on":false,"why":...}` where it was never turned on, was turned off or has expired.
- Exit 1 from `on`, `off` or `status` never proves a window closed: the Coordinator reports the refusal to the owner.
  After a refused `off` it forwards nothing until a later `off` or `on` succeeds.
- Once `on` has replaced a window already open, the Coordinator first gives the owner the command for the id its alarm
  noted, as **The digest** says. It then notes the new window id beside `until` in its earliest-deadline alarm.

**Forwarding.** The Coordinator forwards on wakes alone. On each wake the Coordinator already takes, while `delegate status`
prints `"on":true`, it forwards each waiting Class-B ask. Those wakes are native notes, watcher `blocked` notices, the
anonymous Codex wake, the reconciliation after the owner answers the Coordinator and startup. For each live job in scope
that waits on an ask:

1. Run `node .agents/herdr/fabraik-queue/queue.mjs delegate check <terminal> --home <dir>`. It prints
   `{"window":<id>,"chief":"t3","terminal":<t>,"askId":<id>,"card":<N>,"checkpoint":<header>}` only for a waiting Class-B
   ask while the window's Chief is still the live process that opened it, and its job would stay within the cap below
   and, for a `B extra pass`, has fewer than two such answers and, for a `B simplify`, has had no trim;
   `<header>` is the ask's tab headers joined by `, `. On exit 1 it forwards nothing, and the ask stays with the owner.
2. Send `hc send <chief> "Delegated checkpoint: terminal <t> ask <askId>, card #<N>, <checkpoint>."`, once for each
   (window, askId) pair. It keeps the pairs it has sent.

A wake skipped while the Coordinator waits on an owner question is not lost: the reconciliation after the answer checks
and forwards the ask. An ask still waiting when another window opens is a new pair.

**The digest.** `delegate digest` prints the newest window and `delegate digest <window>` the named one, as the owner's
morning ledger of Chief's answers. Its header is `Chief delegation window <id> from <iso> to <iso>[, closed at <iso>]:
<n> recorded answer attempt(s)`, with `attempt` plural unless `<n>` is 1, or `…: no recorded answer attempts`. Each
attempt then has a numbered entry, `<k>. card #<N>, answered at <iso>`, with labelled lines for `project`,
`repository`, `checkpoint`, `options shown`, `choice picked`, `rationale`, `answer delivery` and `change`, and
`follow-up` where a tab is headed `B backlog`; an ask of several tabs repeats `checkpoint` to `choice picked` for
each. Text a job or Chief wrote is one JSON string, so it never reads as another line, or `withheld: <why>` where it
holds an `Authorization` header, as `project` and `repository` do where the folder's path holds one. A field that
cannot be shown reads `unavailable: <why>`, as `options shown` and `rationale` do for an answer recorded before the
audit kept them.

`repository` is the job's own product checkout and `project` its folder name. Where the job's worktree sits at
`worktrees/<name>/job-<card>` under the audited folder, as a Home's Codex jobs do, they come only from a saved Codex
question that names its product repository. Without one, `project`, `repository` and `change` read
`unavailable: <why>` and no pull request is looked up. `follow-up` says that any card filed on the answer is not
recorded in the ledger, so look on the project's board, or that the board cannot be named where the project is
unavailable.

`change` names each pull request from the repository's own branch `job/<N>`, never a fork's: `merged at <iso>, commit
<sha>`, `open, not merged` or `closed without merging`. It is read as the command runs, from the GitHub repository the
folder points to now; the audit does not record which one that was then. Before reverting one, open it and check that it
holds the decision. A change delivered any other way reads as none found. `answer delivery` is about the job receiving
the answer, never the merge, and is one of:

- `delivered`: the folder's `answer.json` still hashes to the audited answer and `end.json` is the runtime's own
  receipt, `{"reason":"delivered","via":"panel"}` for a Claude Code ask or `{"reason":"sent-to-codex","via":"chief"}`
  for a Codex ask;
- `taken, delivery unconfirmed`: the job's hook took it, with no such receipt;
- `withdrawn`: the relay audited it and then failed to publish it;
- `not delivered`: the ask's folder does not show the audited answer taken;
- `delivery unknown`: the ask's folder cannot be read.

An invalid audit line fails the command with exit 1 and prints nothing. At the earliest-deadline alarm for `until` the
Coordinator runs `delegate status`, and on the owner's message turning it off, `delegate off`. Only once that prints
`"on":false` does it tell him the window ended and give him this command for his own terminal, with absolute paths and
the id the alarm noted or `off` printed, never the newest window:
`node <root>/.agents/herdr/fabraik-queue/queue.mjs delegate digest <window> --home <dir>`. It never runs it, or reads
or posts its output, which may hold a credential no check knows.

**Chief's answer.** Chief answers from its own tab, because the relay checks that the answer comes from inside the
Chief process that opened the window. It reads the ask with `waiting-menu <terminal>` and the window id with `delegate
status`, then runs
`node .agents/herdr/fabraik-queue/queue.mjs answer-menu <terminal> <askId> --answer '<json>' --home <dir>` with one
entry keyed by the native `id` Codex gives, the `q<n>` id the Antigravity hook prints in `waiting-menu`, or Claude
Code's exact question text, as printed. The answer carries a `rationale`, 1 to 300 printable characters with no
credential and not blank, saying why Chief chose as it did:

```json
{"format":1,"askId":"<askId>","by":"chief","window":"<window>","answers":{"<id or question text>":{"choices":["<label>"]}},"rationale":"<why>"}
```

An ask with several tabs takes one entry for each. The relay refuses a Chief answer for any ask that is not eligible as
above, one with no rationale or a bad one (`Chief's answer gives no rationale`, `Chief's rationale must be 1 to 300
printable characters with no credential`), a tab whose choices are not distinct labels with text descriptions
(`a tab's choices are not distinct labels with text descriptions`), an audit with no opening line for the open window
(`the Chief delegation audit holds no opening line for this window`), a closed, expired or other window, a caller
that is not the window's Chief terminal and process, a second attempt on the same ask in the window, whether the
first was withdrawn or uncertain, a third `B extra pass` for the same job, a second `B simplify` for the same job
(`the job's one Chief trim is spent`), an ask that no longer waits when the relay holds the queue's lock (`the question
could not be confirmed as still waiting, so nothing was recorded`), a job past the cap, any `panel` or `coordinator`
answer sent from Chief's terminal, and a decision record over 2048 bytes (`its decision record is over 2048 bytes`). A
refused ask stays with the owner, and Chief does not retry it.

The cap is 10 ordinary decisions for a job in a window, where a job is its main checkout and card. Each question of an
ask is one decision, a withdrawn answer is not counted, an answer whose delivery is uncertain is, and a `B extra pass`
in either audit shape is left out. An ask that would take the job past 10 is refused at forwarding, by the relay and by
the hook, and goes to the owner. A new window starts at zero. A `B simplify` counts as one of the ten and is also
limited to one for a job in all windows together. Either choice spends it, as does an answer whose delivery is uncertain
or that the hook set aside, even where the same ask still waits in a later window; a withdrawn one does not.

The relay records the answer in the window's audit before it publishes it: one line for the attempt, holding each tab's
header, its options with their descriptions and the choice, and the rationale. The job's hook recomputes that line from
the ask and the answer it checked and takes the answer only while the same window is open and the line matches, so an
answer after the window closes or expires, or one whose line does not match, is set aside and the ask keeps waiting.

## Claude Code review approvals

During an open window Chief may approve one of the two cases below for a Claude Code job, including a sign-off
card outside the guard floor. Leave a disclosed failure, even after a successful rerun, or a deferral mixed with
testing gaps to the owner. A card marked `show-me-first` always waits for the owner.

### Claude Code testing gaps

Chief may accept the exact `Untested:` disclosures. Both the saved write-up and the published body must qualify under
[the merge route](herdr-job.md#the-merge-route), with `Failed: none`, at least one disclosed `Untested:` line and
`deferred=0`. Independent review and Chief must judge whether a gap outside the guard floor hides a security
defect or a finding that the Finding bar requires the job to fix. If in doubt, leave the question for the owner.

### Claude Code deferrals

Chief may approve only findings the [Repair stop](repair-stop.md) allows the owner to defer. The saved write-up
and published body must contain the same single validated structured review record with at least one deferral
and no disclosed failures or testing gaps. Prose alone never qualifies. Check each deferred finding against
the question and its `followUp`. The record can use either form or both.

- **Issue number.** Read the issue and check that it describes the finding. Each number must be positive,
  distinct and different from the job's own. The writer checks each issue live as described below.
- **`"accepted-wont-fix"`.** The job proposes no ticket. Only the owner or Chief can accept that choice.
  Judge each marked finding independently. Accept a low-risk edge case only when every fix costs more than
  it is worth. Keep real defects in `Backlog`. For the morning digest, give each marked finding's identifier
  and the reason it needs no ticket in your single `rationale`. The relay checks format and size. You judge
  the reasons. Leave the whole question to the owner if anything is unclear or the reasons cannot fit within
  300 printable characters and a 2,048-byte decision record.

### Recording either approval

**Question and answer.** Use [the approval question](owner-answer.md#a-herdr-job) unchanged. The Queue must see a
job's `AskUserQuestion` with no role, version or version error, one single-select tab and the exact final review
line for that card. Only the question text may contain line feeds. The credential, other control character and
checkout checks still apply. Chief can pick only the first restored option. Other runtimes, mixed menus and the
retry headers stay with the owner.

| Header | Restored options in order | Owner-only retry |
|---|---|---|
| `Testing gaps` | `Merge and accept these testing gaps`, `Park the card` | `Owner gaps` |
| `Deferral` | `Merge and defer these findings`, `Run one more pass`, `Park the card` | `Owner defer` |

Chief uses **Chief's answer** above with the whole question as the answer key. Copy the final line and the whole
question exactly from `waiting-menu`, in this order, using the job's terminal and the current window's answer.

`node .agents/herdr/fabraik-queue/queue.mjs answer-menu <terminal> <askId> --answer '<json>' '--covers=<exact final line>' '--shown=<whole question>' --home <dir>`

The Queue resolves the registered writer, then rechecks the waiting question under lock before auditing and
publishing the answer. It counts as one ordinary decision against the ten per job per window. The morning ledger
reports delivery even if approval fails.

**Recording the decision.** The hook records delivery first. The Queue waits up to 30 seconds for Claude's matching
receipt, then invokes the registered writer once outside the job. The job and Chief never run this command themselves.
The Queue passes these arguments from the question and answer, adding `--project=<name> --clone=<path>` in the
registered Home for an enrolled project.

`node scripts/owner-queue.mjs approve-deferral --card=<card> --pull=<url> --head=<head> --review=<fingerprint> --kind=<testing-gaps|deferral> '--shown=<whole question>' --terminal=<terminal> --ask-id=<askId> --window=<window>`

The kind must match the delivered question. The last three arguments travel together. A partial set or a call from the job fails.

1. The writer checks the registered checkout and worktree, job branch, unique open pull request, exact head, review,
   shown lines and live marker. It compares the head directly with pinned fetched `main`, with Git lazy fetching and
   replacement objects disabled. Changes to the guard floor (including which guard paths the manifest lists),
   the threat model or the guard-loosening ledger (index or entries) block it. Tier 3 or higher settings changes need owner approval for this head
   and policy. On enrolled projects the Home classifies the change without running product code.
   The writer resolves the project's board only if there are numbered follow-ups and checks every one live on GitHub.
   Each issue must match the repository and issue number and be `OPEN`. The full list of project items, including
   archived ones, must show exactly one match for the board owner and project number, unarchived with single-select
   `Status` set to `Backlog`. Missing, ambiguous or incomplete results block approval. The writer reads the approval
   status last. Unreadable evidence stops it. A covering owner or Chief approval needs no write.
2. After all slow reads, the writer briefly locks the Queue to verify registration, the open window, exact question,
   answer and unwithdrawn audit entry, the hook's take and Claude's delivery receipt. A newer or tied question for
   the same repository and card in any terminal, even one already ended, blocks it. At release the window must still
   be open and the take must be less than 20 seconds old.
3. After unlocking, the writer sends one status request and reads the result back even if the reply was lost. It
   never retries the write. A request in flight can land after the owner closes the window. Readback must confirm
   Chief, the kind and count, the pull request, exact head and review fingerprint. Neither approval carries across
   a rebase. [The check contract](merge-on-evidence.md#7-push-authorisation-merging-on-evidence) requires no new
   board read at merge. Later board moves do not revoke approval.
   The Queue records success or failure beside the question, bound to the window, ask and answer hash.

**Resuming.** After recording delivery, the post-answer hook waits up to 30 seconds, reading only that settlement.
On failure, mismatch or timeout it directs the job to the owner. Follow steps 3 and 5 under **A deferral or a
settings change** in [the merge route](herdr-job.md#the-merge-route). The answer text and delivery receipt alone
approve nothing.
