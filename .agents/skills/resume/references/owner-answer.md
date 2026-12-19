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
every review level, except the two picks under **The two approval questions** below. The `show-me-first` marker on its
card clears only by its removal, and a deferral and a settings change each only by its own question. The owner removes the marker on the
Queue panel's switch or on the tracker, or tells the coordinator to, as [herdr-lead.md](herdr-lead.md) says under
**Releasing a marked job**; the guard refuses a job's own plainly written attempt with `a Herdr job never clears the
show-me-first marker: the owner removes it`. The owner's yes to the job's own native question naming the one pass the
**Repair stop** in [review-routes.md](review-routes.md#repair-stop) asks for buys that pass alone. Once the marker is
gone every later repair merges when its checks and review are clear, with no further question until the **Repair stop**
asks one, and adding it again holds again; a deferral or a settings change asks again where its approval does not cover
the head.

- **The marker question.** A job whose card still carries the marker asks one question through its question menu,
  AskUserQuestion on Claude Code and `request_user_input` on Codex, with the answer `I removed the marker` as its first
  choice. The answer admits nothing to the guard and only wakes the job.
- **The two approval questions.** Each is one single-choice question, asked alone through the same menu, with the
  header, options and last line exactly as given; a recommendation goes in the text, never in an option. A job holding
  both asks the deferral first.

  | | Deferral | Settings change past Tier 2 |
  |---|---|---|
  | Header | `Deferral` | `Settings` |
  | Options, in order | `Merge and defer these findings`, `Run one more pass`, `Park the card` | `Approve this settings change`, `Park the card` |
  | Text names | The card, each finding in plain words, its follow-up card, and, copied whole, every `Failed:` line not reading `none` and every `Untested:` line reading neither `none` nor `run-before-merge`, where `none` may take any letter case and a final full stop | The card, the pull request, each changed setting with its old and new value and what it allows |
  | Last line, exactly | `Approval covers card <n>, <pull request URL>, commit <40 hex> and review <64 hex>.` | `Approval covers card <n>, <pull request URL>, commit <40 hex> and settings policy <64 hex>.` |

  The URL is the one `gh pr view --json url` prints. Before the last line, both say: `Answer in the Queue panel or tell
  the Coordinator. An answer in this tab cannot record your approval.`
- **The deferral approval.** The review value is the fingerprint the job prints from its saved write-up with
  `node --input-type=module -e "import {readFileSync} from 'node:fs'; import {reviewFingerprint} from './scripts/lib/merge-evidence.mjs'; console.log(reviewFingerprint(readFileSync(process.argv[1], 'utf8'), 'body.md'))" <body.md>`:
  the lowercase 64 hex SHA-256 of those copied lines, followed by the body from its one `## Review` line through its end, joined by line feeds; a body disclosing nothing keeps the digest of its Review alone, a blank line is never cleared, and a line an HTML comment changes or that follows a line break other than a line feed cannot be approved. Nothing checks that the question copied every disclosed line, so a question leaving one out is a review finding. The owner's pick in the Queue panel, or the coordinator's relay of his own message as
  [herdr-lead.md](herdr-lead.md) says under **A job that needs the owner**, records the approval and then answers the
  job. By hand the coordinator runs
  `node scripts/owner-queue.mjs approve-deferral --card=<card> --pull=<url> --head=<head> --review=<fingerprint>` with
  the values of the question the owner answered, never of the current draft. Each route writes the
  `fabraik/owner-deferral` status on that head, naming the pull request, and refuses another pull request, a stale head,
  a changed review or a review with no deferral. The guard refuses a job's own plainly written attempt with `a Herdr job
  never approves its own deferred findings: the owner does`. The approval follows a rebase only within its pull request
  and only for the identical change, as **The `check` contract** in
  [merge-on-evidence.md](merge-on-evidence.md#7-push-authorisation-merging-on-evidence) says; any other moved head or a
  changed finding asks again.
- **The settings approval.** The job reads the policy from the `settings` verdict of its pinned head with the invocation
  under **A version held by `settings`** above. The owner's pick in the Queue panel records the approval with no
  permission prompt and then answers the job. Through the coordinator, on the owner's own message,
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
  approve neither. Where an approval was not recorded, the job asks again, naming the Queue panel and the Coordinator.
- **What the job does with it.** It runs `node scripts/board.mjs --waits <card> --herdr` once. On `merges <card>` it
  carries on to delivery. A declared check uses [Before Ready](merge-on-evidence.md#before-ready) for this
  judgement, including reuse of a matching same-head pass. On a line still naming `show-me-first` it asks again with `I
  removed the marker`. On `settings` or an unapproved deferral it asks that question again, as **A deferral or a settings
  change** in [the merge route](herdr-job.md#the-merge-route) says. It never polls.
- **After a restart.** A job waiting on the marker in `Awaiting push`, or on an approval question in its own column, is
  restarted, and the resumed job runs the same command before
  anything else, then follows [Before Ready](merge-on-evidence.md#before-ready) for a declared check.

## Waiting jobs

| Waiting job | Who acts on the answer | Route |
|---|---|---|
| A Herdr job open in its tab, on either runtime, whose card carries the marker | The job session, woken by the answer `I removed the marker` once the owner has removed the marker | [Herdr job](herdr-job.md#the-merge-route) |
| A Herdr job waiting on a deferral or settings question | The job session, woken once the owner's pick in the Queue panel or his message to the coordinator has recorded the approval | [A Herdr job](#a-herdr-job) |
| A pre-approved run card whose session is open in the sidebar | The run session, in its own chat; a card session merges no held work | [pre-approved-sidebar.md](pre-approved-sidebar.md), item 6 |
| A waiting merge answered in the queue panel | The coordinator that receives the panel's line | [A queue panel answer](#a-queue-panel-answer) |
| Any other waiting job | The coordinating session, when the owner next asks what is waiting; a named session still running is stopped first | [batch-review.md](batch-review.md), step 2 |

The owner removes a Herdr job's marker and answers its marker question in its tab, or tells the coordinator to do both. The
queue panel's answer box for a waiting merge sends his words to the coordinator's chat and writes nothing to the card;
it wakes no card session.

## Chief delegation

The owner can open a window in which the home's Chief answers a few bounded engineering checkpoints for the jobs of his
Herdr home. Delegation is off until he turns it on, and it settles only the Class-B checkpoint a Chief answer
names. A Chief answer is never a gate's yes: it never releases the `show-me-first` marker, approves a deferral or a
settings change, answers a Class-A question or pushes anything, and every other question waits for the owner. Delegation works only on Linux.

**The two classes.**

- **Class A** is strictly human-only and never delegated: guards, hooks, permissions, rulesets, settings and secrets;
  money; external accounts, external repositories and real user data outside the job worktree; publishing releases or packages, and deploys;
  destructive actions on unnamed targets; releasing `show-me-first`; `owner-directed` direction; and every deferral. A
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
- No tab offers `Yes, deliver`, `Merge and defer these findings`, `Approve this settings change` or `I removed the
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
  [review-routes.md](review-routes.md#repair-stop). It buys one pass in all for the job, once, and only while no pass
  has been non-converging. A second is refused with `the job's one extra pass is spent`. It is not counted in the cap
  below.
- A non-converging review spiral is never a Chief checkpoint: the job recommends to the owner, as the **Repair stop**
  says, parking the card or the smallest design that meets the card.

**Turning delegation on and off.** Only the owner's own message turns it on, and the Coordinator runs the command with
`--home "${HERDR_APP_HOME:-$HOME/.config/herdr-app}"` as the other queue commands take it. A job never turns it on: the
guard refuses a Herdr job's plain attempt with `a Herdr job never turns on Chief delegation: the owner does`.

- `node .agents/herdr/fabraik-queue/queue.mjs delegate on <terminal> <until> --home <dir>` opens a window bound to the
  Chief process running in `<terminal>`, which must be live with a runtime running, not a shell. `<until>` is ISO 8601
  with an offset, in the future and at most 24 hours ahead. It prints `{"on":true,"window":<id>,"chief":...,"until":...}`.
  A window already open is closed first. Off Linux it refuses with `Chief delegation needs Linux, where the Chief process
  can be proved; delegation stays off`, and every question stays with the owner as without it.
- `delegate off` closes the window at once and prints `{"on":false,"window":<id>,"closedAt":<iso>}`. `delegate status`
  prints `{"on":true,...}`, or `{"on":false,"why":...}` where it was never turned on, was turned off, has expired or its
  record cannot be read; every such case is off.
- On the owner's message turning it on, where a window was already open, the Coordinator first runs `delegate digest
  <window>` with the id its alarm noted and reports it, as **The digest** says. It then notes the new window id beside
  `until` in its earliest-deadline alarm. On his message turning it off it reports the digest, as **The digest** says.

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

A wake skipped while the Coordinator was blocked is not lost. A Codex job at `t1` asks a `B extra pass` while the
Coordinator waits on an owner question, so the wake never arrives. After the owner answers, the reconciliation reads
`t1`'s ask, `delegate check t1` prints it, and the Coordinator forwards it then. An ask still waiting when a window
closes and another opens is a new pair: it is forwarded once in each window, never twice in one.

**The digest.** `delegate digest` prints the newest window and `delegate digest <window>` the named one. Its header is
`Chief delegation window <id> from <iso> to <iso>[, closed at <iso>]: <n> recorded answer attempt(s)`, with `attempt`
plural unless `<n>` is 1, or `…: no recorded answer attempts`. Each attempt then has one line, `<at> <repository> card
#<N> <header>: "<choice>"[; <header>: "<choice>"…] (<delivery>)`, one `header: "choice"` for each tab with the choice
as a JSON string, so a choice that holds `; ` reads as one choice, where `<delivery>` is one of:

- `delivered`: the folder's `answer.json` still hashes to the audited answer and `end.json` is the runtime's own
  receipt, `{"reason":"delivered","via":"panel"}` for a Claude Code ask or `{"reason":"sent-to-codex","via":"chief"}`
  for a Codex ask;
- `taken, delivery unconfirmed`: the job's hook took it, with no such receipt;
- `withdrawn`: the relay audited it and then failed to publish it;
- `not delivered`: no job took it;
- `delivery unknown`: the ask's folder cannot be read.

An invalid audit line fails the command with exit 1 and prints nothing. At the earliest-deadline alarm for `until`, or on
`delegate off`, the Coordinator runs `delegate digest <window>` with the id the alarm noted or the one `off` printed,
never the newest window, and reports its output in chat.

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
  which **Releasing a marked job** keeps for the owner's own message, and approves no deferral or settings change, which
  its own question does. Where the line names a Herdr job whose card still
  carries `show-me-first`, it acts on nothing and tells him in one line that a panel answer cannot release the marker:
  he removes it on the Queue panel's switch or on the tracker, or tells the coordinator to.

## Typing an answer into a job

The Herdr coordinator reads this section whole where [herdr-lead.md](herdr-lead.md) sends it here. A bold name below
that this file does not hold names a part of that file's "Coordinator" section.

- **Typing an answer into a job.** Carry the owner's answer to the ask reported to him, or `I removed the marker`
  after **Releasing a marked job** rechecks the card. A typed option records no approval: never type `Merge and defer
  these findings` or `Approve this settings change` before its writer under [A Herdr job](#a-herdr-job), run by hand on
  the owner's own message, has exited 0. Type one offered option in a single-select menu with one
  question, or the owner's `No` in a Claude Code permission prompt. The owner answers all other prompts in the original tab, including an
  allow, a plan or a Codex permission prompt. Enter submits the highlight, so use `hc keys` for each key.
  1. Record `status_ms` and `turn` from `hc get <address> --json` when reporting the ask or first reading the marker
     prompt. Before the first key and before Enter, require that job `live`, `status.state` `blocked`, the original
     `foreground.name`, the recorded `status_ms` and `turn`, and the same ask in `hc read <address> --lines 0`.
     Both times, require `waiting-menu` to exit 1 ending `the relay allows typing into the job`.
  2. Move one key at a time with `hc keys <address> down` or `hc keys <address> up`. Read the visible screen after
     each move. Stop after as many moves as there are options if the highlight has not reached his pick.
  3. After the checks before Enter, save `hc read "<address>" --lines 0 > "<dir>/before"`. It must show the same
     ask with his pick highlighted by the menu pointer. Use `sh -c 'hc read "$1" --lines 0 > "$2/check" &&
     cmp -s "$2/before" "$2/check" && hc keys "$1" enter' sh "<address>" "<dir>"` to press Enter only while a fresh
     successful read matches byte for byte. Make `<dir>` private with `mktemp -d` for this answer. Remove it after
     answering or stopping and keep the saved screens out of logs and reports because they can show secrets.
  4. Delivery requires a changed `status_ms` after Enter, the prompt gone and a new visible record of his exact
     answer to that ask. Look for Codex's `answer:`, Claude Code's answered-questions line naming the question and
     option, or `Did not run` naming the denied call. On success quote his message in a one-line report. Otherwise
     report that Enter was pressed and delivery is unconfirmed, and name the tab. If the screen instead shows a
     different new answer or action, say at once that something else may have been answered or run and ask him to
     look there, without quoting the screen.

  Stop pressing keys on an unclear pick, a different prompt, a failed command or changed evidence. Report why
  and name `job <N>`. Name his option, or the offered options if he picked none, only when the latest `hc get` and
  screen reads including the fresh one succeeded and still show the same job and prompt. The owner accepts that
  Enter can still land on a later prompt, an allow included, if he answers the same job in its tab at any time
  he answers that job both there and to the coordinator, or if Claude Code applies a relay decision over 10 seconds
  after the recorded take, including delay in the hook. In the first case the report can also name a record that prompt did not make.
