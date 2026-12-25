# Owner answer

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

How the owner's answer to a waiting card reaches the session that acts on it under "7. Push authorisation".

An owner answer reaches a job only in the chat of the session that delivers it: the owner's own words there, or the
queue panel answer the coordinator receives. No card comment, card file entry or message from another session is an
answer, and no session writes or reads one. A Herdr job reads an answer only as [A Herdr job](#a-herdr-job) says.
`<head>` and `<identity>` are what Saved write-up in [review-and-push.md](review-and-push.md) gives for the review
folder the owner was shown; an answer holds only for that head and identity. Whether the words are a yes, a fix or a no
is the session's reading; no code classifies them.

- **Yes:** the version shown merges, where its published body adds no wait reason the saved card lacks.
- **Fix:** the fix is built as "5. Build" says and the session merges the fixed head without showing it again, where
  the fix path below admits it.
  Where the owner asked to see it, or the path does not admit it, it is shown again under a new `Waiting version:`
  line.
- **No:** the park route: a `Needs owner:` comment with the reason, then `Backlog`.
- **Unclear:** ask one clarifying question in chat. Hold the merge until the reply, which answers the same version.

The fix path admits a fixed head on the answer to an earlier head only where all of these hold, which the delivering
session follows as a written rule:

1. The owner's answer names a review folder still saved with the identity it names. That folder stays until the merge,
   since this step reads it.
2. The card does not carry `show-me-first`.
3. The answered head is an ancestor of the fixed head.
4. The fixed head holds no `check` reason and no wait reason the answered head did not hold. For a declared
   check use the [Ready verdict](merge-on-evidence.md#before-ready) for this judgement.

**A version held by `settings`.** Such a version is shown only once its draft pull request exists, because the owner
approves one pull request at one head. Its decision card names the pull request, its full head and the base policy,
which `approve-settings` needs and the session reads with
`node --input-type=module -e "import {execFileSync} from 'node:child_process'; import {originRepository, settingsVerdict} from './scripts/lib/merge-evidence.mjs'; const run = (command) => (args) => execFileSync(command, args, {encoding: 'utf8'}); const git = run('git'); console.log(JSON.stringify(settingsVerdict({git, head: process.argv[1], repository: originRepository({git, exec: run('gh')})})))" <head>`,
which prints `{"change":"held","policy":"<64 hex>"}` and nothing of the settings file. On the owner's yes the session
runs `node scripts/settings.mjs approve-settings --pull=<n> --head=<40 hex> --base=<64 hex>` with those values, and the
owner approves the command at the runtime's permission prompt; the session then judges the pull request again before
ready and merges with `--match-head-commit <head>`, as [Deliver](deliver.md) says. A fixed head or a moved policy is
shown again, so the fix path above never carries `settings`.

## A Herdr job

A Herdr job reads no card comment, local file or menu answer as approval to merge or defer, on either runtime and at
every review level, except the picks under **The approval questions** below. The `show-me-first` marker on its
card clears only by its removal, and a deferral, testing gaps and a settings change each only by its own question. The owner removes the marker on the
Queue panel's switch, by a release in its Decisions or on the tracker, or tells the coordinator to, as [herdr-lead.md](herdr-lead.md) says under
**Releasing a marked job**; the guard refuses a job's own plainly written attempt with `a Herdr job never clears the
show-me-first marker: the owner removes it`. The owner's yes to the job's own native question naming the one pass the
**Repair stop** in [repair-stop.md](repair-stop.md) asks for buys that pass alone. Once the marker is
gone every later repair merges when its checks and review are clear, with no further question until the **Repair stop**
asks one, and adding it again holds again; a deferral, testing gaps or a settings change asks again where its approval does not cover
the head.

- **Prepare the approval.** Before asking a deferral, testing-gaps or settings question, and after publishing the draft's final
  body, the job runs `node <home>/scripts/owner-queue.mjs prepare-approval --card=<card> --kind=<deferral|testing-gaps|settings>`,
  where `<home>` is the checkout whose scripts serve the job, adding `--project=<name> --clone=<path>` under a Home
  as [herdr-home.md](herdr-home.md) gives. A Codex job whose prompt gives the pinned spelling runs
  `node "$FABRAIK_WORKFLOW_ROOT/scripts/owner-queue.mjs" prepare-approval` with the same arguments. On exit 0,
  `ready-to-ask`, it asks with the printed `covers` value as the
  question's last line. On exit 3, `already-approved`, it asks nothing and acts as **What the job does with it** says.
  On exit 4, `repair-required`, it repairs each listed cause, publishes again and reruns the command, and never asks
  while it fails. Exit 1 names what it could not read.
- **The marker question.** A job whose card still carries the marker asks one question through its question menu,
  AskUserQuestion on Claude Code and `request_user_input` on Codex, with the answer `I removed the marker` as its first
  choice. The answer admits nothing to the guard and only wakes the job.
- **The approval questions.** Each is one single-choice question, asked alone through the same menu, with the
  header, options and last line exactly as given; a recommendation goes in the text, never in an option. A job holding
  a settings change and a deferral or testing gaps asks the deferral or testing gaps first. No approval question offers `Yes, deliver`: the Queue refuses an approving pick from a question that also offers it, since the panel draws such a menu as a delivery.

  | | Deferral | Testing gaps | Settings change past Tier 2 |
  |---|---|---|---|
  | Header | `Deferral` | `Testing gaps` | `Settings` |
  | Options, in order | `Merge and defer these findings`, `Run one more pass`, `Park the card` | `Merge and accept these testing gaps`, `Park the card` | `Approve this settings change`, `Park the card` |
  | Text names | The card, each finding in plain words, its follow-up card, and, copied whole, every `Failed:` line not reading `none` and every `Untested:` line reading neither `none` nor `run-before-merge`, where `none` may take any letter case and a final full stop | The card, the pull request and the review's one line, and every `Failed:` and `Untested:` line the deferral column lists, copied whole, once each, in body order | The card, the pull request, each changed setting with its old and new value and what it allows |
  | Last line, exactly | `Approval covers card <n>, <pull request URL>, commit <40 hex> and review <64 hex>.` | `Approval covers card <n>, <pull request URL>, commit <40 hex> and review <64 hex>.` | `Approval covers card <n>, <pull request URL>, commit <40 hex> and settings policy <64 hex>.` |

  The URL is the one `gh pr view --json url` prints. Before the last line, each says: `Answer in the Queue panel or tell
  the Coordinator. An answer in this tab cannot record your approval.`
- **The deferral approval.** The review value is the fingerprint in the `covers` line `prepare-approval` prints:
  the lowercase 64 hex SHA-256 of those copied lines, and then the body's lines from its one `## Review` line through its last non-empty line, each followed by a line feed; empty lines ending the body change nothing, a body disclosing nothing keeps the digest of its Review alone, a blank line is never cleared, and a line an HTML comment changes or that follows a line break other than a line feed cannot be approved. Nothing checks that the question copied every disclosed line, so a question leaving one out is a review finding. The owner's pick in the Queue panel, or the coordinator's relay of his own message as
  [herdr-lead.md](herdr-lead.md) says under **A job that needs the owner**, records the approval and then answers the
  job. By hand the coordinator runs
  `node scripts/owner-queue.mjs approve-deferral --card=<card> --pull=<url> --head=<head> --review=<fingerprint>` with
  the values of the question the owner answered, never of the current draft. Each route writes the
  `fabraik/owner-deferral` status on that head, naming the pull request, and refuses another pull request, a stale head,
  a changed review or a review with no deferral. It also refuses whatever `prepare-approval` would report as `repair-required`. The guard refuses a job's own plainly written attempt with `a Herdr job
  never approves its own deferred findings: the owner does`. The approval follows a rebase only within its pull request
  and only for the identical change, as **The `check` contract** in
  [merge-on-evidence.md](merge-on-evidence.md#7-push-authorisation-merging-on-evidence) says; any other moved head or a
  changed finding asks again.
- **The testing-gaps approval.** A review that defers nothing but discloses a `Failed:` or `Untested:` line asks this
  question, never the deferral; [the merge route](herdr-job.md#the-merge-route) says when it qualifies and holds. The
  review value is the same fingerprint, and the owner's pick records the approval as the deferral's does. By hand the
  coordinator runs
  `node scripts/owner-queue.mjs approve-deferral --card=<card> --pull=<url> --head=<head> --review=<fingerprint> --kind=testing-gaps '--shown=<question text>'`
  with the whole text of the question the owner answered. The writer refuses a body that does not qualify and a question
  whose disclosed lines differ from the body's, each listed once in body order, and otherwise writes the
  `fabraik/owner-deferral` status `Owner accepted disclosed testing gaps at review <64 hex>`. The guard refuses a job's
  own plainly written attempt with `a Herdr job never approves its own deferred findings: the owner does`, and the Queue
  panel refuses a job's own pick with `a Herdr job never approves its own testing gaps: the owner does`; Chief and the
  job never answer it. For an enrolled project under a Home, the coordinator adds `--project=<name> --clone=<path>`, as
  [herdr-home.md](herdr-home.md) gives.
- **The settings approval.** The job reads the policy from the `covers` line `prepare-approval` prints, as **Prepare the
  approval** says. The owner's pick in the Queue panel records the approval with no permission prompt and then answers
  the job. Through the coordinator, on the owner's own message,
  `node scripts/settings.mjs approve-settings --pull=<n> --head=<40 hex> --base=<64 hex>` runs first with the values of
  the question he answered, never of the current draft, and he allows it at the runtime's permission prompt in the
  coordinator's pane; the relay, which records nothing itself, follows only after exit 0. For an enrolled project under a
  Home, the Queue panel and the Home coordinator pass `--project=<name> --clone=<path>` to the Home's `scripts/settings.mjs`,
  as [herdr-home.md](herdr-home.md) gives. Each route writes the
  `fabraik/owner-settings` status on that head and refuses a stale head, a moved policy, a pull request that is not open,
  from this repository and based on `main`, and one holding no such change; a repeat prints `already approved` and
  writes nothing. The guard refuses a job's own plainly written approval with `a Herdr job never approves its own
  settings change: the owner does`. The approval never follows a rebase: a moved head, or a change to fetched main's
  settings file or classifier, asks again.
- **What records nothing.** A pick in the job's own tab, a panel answer sent from a Herdr terminal and a Chief answer
  approve nothing. Where an approval was not recorded, the job asks again, naming the Queue panel and the Coordinator.
- **What the job does with it.** It runs `node scripts/board.mjs --waits <card> --herdr` once. On `merges <card>` it
  carries on to delivery. A declared check uses [Before Ready](merge-on-evidence.md#before-ready) for this
  judgement, including reuse of a matching same-head pass. On a line still naming `show-me-first` it asks again with `I
  removed the marker`. On `settings`, an unapproved deferral or unapproved testing gaps it asks that question again, as **A deferral or a settings
  change** in [the merge route](herdr-job.md#the-merge-route) says. It never polls.
- **After a restart.** A job waiting on the marker in `Awaiting push`, or on an approval question in its own column, is
  restarted, and the resumed job runs the same command before
  anything else, then follows [Before Ready](merge-on-evidence.md#before-ready) for a declared check.

## Waiting jobs

| Waiting job | Who acts on the answer | Route |
|---|---|---|
| A Herdr job open in its tab, on either runtime, whose card carries the marker | The job session, woken by the answer `I removed the marker` once the owner has removed the marker | [Herdr job](herdr-job.md#the-merge-route) |
| A Herdr job waiting on a deferral, testing-gaps or settings question | The job session, woken once the owner's pick in the Queue panel or his message to the coordinator has recorded the approval | [A Herdr job](#a-herdr-job) |
| A pre-approved run card whose session is open in the sidebar | The run session, in its own chat; a card session merges no held work | [pre-approved-sidebar.md](pre-approved-sidebar.md), item 6 |
| A waiting merge answered in the queue panel | The coordinator that receives the panel's line | [A queue panel answer](#a-queue-panel-answer) |
| Any other waiting job | The coordinating session, when the owner next asks what is waiting; a named session still running is stopped first | [batch-review.md](batch-review.md), step 2 |

The owner removes a Herdr job's marker and answers its marker question in its tab, or turns Show me first off on the
Queue panel's Board or releases the version he was shown in its Decisions, either of which does both, or tells the
coordinator to do both. Where the job changes during a Decisions release, the panel puts the marker back and says so;
where it says instead that the marker is off, or that the release did not finish, the owner checks Show me first on the
Board. The queue panel's answer box for a waiting merge sends his words to the coordinator's chat and writes nothing to
the card; it wakes no card session.

## Chief delegation

The owner can open a window in which the home's Chief answers a few bounded engineering checkpoints for the jobs of his
Herdr home. Delegation is off until he turns it on, and it settles only the Class-B checkpoint a Chief answer
names. A Chief answer is never a gate's yes: it never releases the `show-me-first` marker, approves a deferral, testing gaps or a
settings change, answers a Class-A question or pushes anything, and every other question waits for the owner. Delegation works only on Linux.

**The two classes.**

- **Class A** is strictly human-only and never delegated: guards, hooks, permissions, rulesets, settings and secrets;
  money; external accounts, external repositories and real user data outside the job worktree; publishing releases or packages, and deploys;
  destructive actions on unnamed targets; releasing `show-me-first`; `owner-directed` direction; and every deferral and acceptance of testing gaps. A
  Class-A question stays untouched in the Queue until the owner confirms it directly.
- **Class B** is delegable to Chief only while a window is open: approving at most one extra bounded review/repair check
  on converging work, and resolving internal engineering checkpoints strictly within the card's approved outcome,
  scope and reversibility, such as a plan, a repair, a test list, a documentation alignment or a scope choice.

Any ambiguous, unclassified or unreadable question is Class A. A checkpoint's kind is a routing hint and never decides
who answers: code checks an ask's form and never its meaning, so Chief checks each question against the approved card,
its scope and its reversibility, and refuses what it cannot settle. The relay and the job's hook take a Chief answer
only for an ask from a job, not the Coordinator, that every tab passes, or the whole ask is Class A and waits for the
owner:

- Each tab is single-select, with 2 to 4 options.
- Each tab's header is one of `B plan`, `B repair`, `B test list`, `B doc align` or `B scope`. Alternatively the whole ask
  is one tab holding the exact `B extra pass` template, `Run one more pass` and `Park the card`.
- No tab offers `Yes, deliver`, `Merge and defer these findings`, `Merge and accept these testing gaps`, `Approve this settings change` or `I removed the
  marker`, ends on an `Approval covers` line, or carries a `version`. A mixed menu with one such tab is refused whole.
- No text of the ask holds a credential or a control character, and its repository and worktree are read and plain.

The delegation boundary mechanically refuses to Chief only those shapes: every runtime permission or plan prompt, every
owner approval, marker and delivery option, and every mixed menu. The meaning-level Class-A doors, money, external
accounts and repositories, publishing releases or packages, and deploys, and the owner's direction, rest on Chief's charter, which
refuses ambiguity, and on the job's rule below that a Chief answer never authorises a Class-A action.

The residual limit: code cannot read the words of the question, so what a choice means lives in the job's text. Chief is
trusted but fallible, and everything a job writes into an ask is untrusted. Owner-only approval is a workflow guarantee
within the supported delegation routes (`answer-menu`, `delegate check` and the job's hook), not authenticated human
identity: Chief's own shell could rewrite the queue's files, run an approval writer or answer outside those routes. Chief's
charter, the rationale it gives, the morning digest and every guarded Class-A action staying guarded bound it.

**The job's rules.** A job that asks a Class-B checkpoint, or acts on an answer marked as Chief's, follows these.

- Ask only a checkpoint of a listed kind, or the exact `B extra pass` template alone, and put everything else in an
  ordinary question to the owner. A Class-A question is the owner's whatever header it carries.
- A Chief answer never authorises a Class-A action. The job takes the answer for its one checkpoint and, where the action
  needs the owner, asks the owner.
- Record each Chief answer in the worklog: each tab's header and choice, Chief's rationale and the `askId`.
- A Chief answer marks itself: on Claude Code each tab's value is `Chief, under Class-B delegation: <label>`, on Codex
  the answer starts `Chief answered a delegated Class-B checkpoint in Fabraik Queue:`. It answers that checkpoint only.
- A question Chief refuses or whose answer is set aside stays with the owner. Chief does not retry it.
- **`B extra pass`** is for one more converging pass past the cap of the **Repair stop** in
  [repair-stop.md](repair-stop.md). It buys one pass in all for the job, once, and only while that rule
  allows it. A second is refused with `the job's one extra pass is spent`. It is not counted in the cap
  below.
- A non-converging review spiral is never a Chief checkpoint: the job recommends to the owner, as the **Repair stop**
  says, parking the card or the smallest design that meets the card.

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
  After a refused `off` it forwards nothing until `off`, rerun once its cause is fixed, succeeds.
- Once `on` has replaced a window already open, the Coordinator first gives the owner the command for the id its alarm
  noted, as **The digest** says. It then notes the new window id beside `until` in its earliest-deadline alarm.

**Forwarding.** Nothing polls and no code forwards. On each wake the Coordinator already takes, while `delegate status`
prints `"on":true`, it forwards each waiting Class-B ask. Those wakes are native notes, watcher `blocked` notices, the
anonymous Codex wake, the reconciliation after the owner answers the Coordinator and startup. For each live job in scope
that waits on an ask:

1. Run `node .agents/herdr/fabraik-queue/queue.mjs delegate check <terminal> --home <dir>`. It prints
   `{"window":<id>,"chief":"t3","terminal":<t>,"askId":<id>,"card":<N>,"checkpoint":<header>}` only for a waiting Class-B
   ask while the window's Chief is still the live process that opened it, and its job would stay within the cap below;
   `<header>` is the ask's tab headers joined by `, `. On exit 1 it forwards nothing, and the ask stays with the owner.
2. Send `hc send <chief> "Delegated checkpoint: terminal <t> ask <askId>, card #<N>, <checkpoint>."`, once for each
   (window, askId) pair. It keeps the pairs it has sent.

A wake skipped while the Coordinator waits on an owner question is not lost: the reconciliation after the answer checks
and forwards the ask. An ask still waiting when another window opens is a new pair.

**The digest.** `delegate digest` prints the newest window and `delegate digest <window>` the named one, as the owner's
morning ledger of Chief's answers. Its header is `Chief delegation window <id> from <iso> to <iso>[, closed at <iso>]:
<n> recorded answer attempt(s)`, with `attempt` plural unless `<n>` is 1, or `…: no recorded answer attempts`. Each
attempt then has a numbered entry, `<k>. card #<N>, answered at <iso>`, with labelled lines for `repository`,
`checkpoint`, `options shown`, `choice picked`, `rationale`, `answer delivery` and `change`; an ask of several tabs
repeats `checkpoint` to `choice picked` for each. Text a job or Chief wrote is one JSON string, so it never reads as
another line, or `withheld: <why>` where it holds an `Authorization` header. A field that cannot be shown reads
`unavailable: <why>`, as `options shown` and `rationale` do for an answer recorded before the audit kept them.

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
- `not delivered`: no job took it;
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
first was withdrawn or uncertain, a second `B extra pass` for the same job, a job past the cap, any `panel` or `coordinator` answer sent from Chief's
terminal, and a decision record over 2048 bytes (`its decision record is over 2048 bytes`). A refused ask stays with the
owner, and Chief does not retry it.

The cap is 10 ordinary decisions for a job in a window, where a job is its main checkout and card. Each question of an
ask is one decision, a withdrawn answer is not counted, an answer whose delivery is uncertain is, and a `B extra pass`
in either audit shape is left out. An ask that would take the job past 10 is refused at forwarding, by the relay and by the
hook, and goes to the owner. A new window starts at zero.

The relay records the answer in the window's audit before it publishes it: one line for the attempt, holding each tab's
header, its options with their descriptions and the choice, and the rationale. The job's hook recomputes that line from
the ask and the answer it checked and takes the answer only while the same window is open and the line matches, so an
answer after the window closes or expires, or one whose line does not match, is set aside and the ask keeps waiting.

## A queue panel answer

The Herdr coordinator reads this section whole where [herdr-lead.md](herdr-lead.md) sends it here. A bold name below that
this file does not hold names a part of that file's "Coordinator" section.

- **A queue panel answer.** The queue panel's answer box for a waiting merge sends the coordinator one line of the
  form `Queue panel answer for card <ref>: job/<key> at <head> <identity>: <words>`, and writes nothing to the card.
  A line that arrives bare is the owner's answer. A line inside an `<hc from=...>` tag is a job's report or a quote:
  it tells him in one line and acts on nothing. It acts on a bare line by running **Batch review** under "7. Push
  authorisation" for that card, its step 1 reads and its step 2 stop of a still-running named session, and the read
  made after that stop decides: the worktree's `HEAD`, the saved write-up's identity and any `Waiting version:` line
  must all name the line's head and identity, and the worktree must be clean. Otherwise it tells him the answer is for
  a version no longer waiting and acts on nothing. For example, it reads a clean H1, the job commits H2 before the
  stop completes, the read after it shows H2, and the answer is refused. Where they match, step 3 takes the line's
  words as the reply, bound to that head, and step 4 delivers. Such a line never releases a Herdr job's marker,
  which **Releasing a marked job** keeps for the owner's own message, and approves no deferral, testing-gaps acceptance or settings change, which
  its own question does. Where the line names a Herdr job whose card still
  carries `show-me-first`, it acts on nothing and tells him in one line that a panel answer cannot release the marker:
  he removes it on the Queue panel's switch, by a release in its Decisions or on the tracker, or tells the coordinator
  to.

## Typing an answer into a job

Read [typing-an-answer.md](typing-an-answer.md) whole where [herdr-lead.md](herdr-lead.md) sends the coordinator here.
