# Guard loosenings: Chief and delegation

The exact boundaries of the approved guard loosenings in this subsystem, indexed in
[the ledger](../GUARD-LOOSENINGS.md). Each boundary is the owner's approval as written and grants only what it states.

## L64

PR / Card: #464

On card #464 the owner approved that the home's Chief may answer an ordinary single- or multi-tab job
checkpoint of a listed kind (`B plan`, `B repair`, `B test list`, `B doc align`, `B scope`) beside the exact `B extra pass`
template, where before it answered only three fixed templates. A Chief answer carries a rationale of 1 to 300 printable
characters, is recorded with every tab's options, choice and rationale within 2048 bytes, and takes one attempt for each ask
in a window; a job's ordinary decisions are capped at 10 per window, counted per question by repository and card, and the
one-extra-pass limit stays. The delegation boundary mechanically refuses to Chief every runtime permission or plan prompt,
every owner approval, marker and delivery option, and every mixed menu, except as L80 and L81 permit. The kind is a routing hint only. The meaning-level
doors (money, external accounts and repositories, releases and deploys, the owner's direction) rest on Chief's charter,
which refuses ambiguity, and on the job rule that a Chief answer never authorises a Class-A action; no word scanner reads
a question. Known limits: Chief is trusted with full local shell access and is fallible, and job-authored content is
untrusted; owner-only approval is a workflow guarantee within the supported delegation routes (`answer-menu`,
`delegate check` and the job's hook), not authenticated human identity, so Chief's shell rewriting the queue's files,
running an approval writer or answering outside those routes is not refused.

Guard test:

- `ANTI-REGRESSION: the relay and the job's hook take Chief's answer to an ordinary single- or multi-tab job checkpoint of a listed kind and audit every tab's options with descriptions, its choice and Chief's rationale` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: a declared kind never makes a question Chief's: a permission or plan ask, a Coordinator ask, an owner approval, the marker answer, a delivery option on a Claude or Codex held menu, a mixed menu, a free-text answer, an unread checkout, a credential or control character and a purchase choice offering an owner-only option stay waiting for the owner at forwarding, relay and hook` in `scripts/lib/herdr-queue-chief.test.mjs`
- `a Chief answer without a rationale, or whose decision record with option descriptions would pass the audit line limit, is refused and the ask stays with the owner` in `scripts/lib/herdr-queue-chief.test.mjs`
- `the delegation audit reads legacy checkpoint lines for the digest and the extra pass` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: Chief's ordinary decisions are capped at 10 per job per window at forwarding and relay, counted per question by repository and card, one attempt per ask, a withdrawal excluded, an uncertain delivery counted, extra passes of both shapes left out, and a new window starting at zero` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: a Codex job's hook sets aside Chief's answer to a held menu that offers Yes, deliver on any tab` in `scripts/lib/owner-menu.test.mjs`
- `ANTI-REGRESSION: a job's hook takes Chief's multi-tab answer only where its audit line matches the checked ask and answer, marks every tab as Chief's, and sets aside a mismatched line` in `scripts/lib/owner-menu.test.mjs`
- `ANTI-REGRESSION: a job's hook sets aside a Chief answer that would take its job past 10 decisions in the window` in `scripts/lib/owner-menu.test.mjs`

## L78

PR / Card: #636

On card #636 the owner approved that, beside what L64 grants, the home's Chief may answer in an open window the one-tab `B simplify` question whose choices are exactly `Remove as proposed` and `Park the card`, in that order, on Claude Code and Codex, sign-off cards included. A job, its main checkout and card, gets one in all windows together; either choice, an uncertain delivery or an answer the hook set aside spends it, for that same ask in a later window too, and a withdrawn one does not. It counts toward L64's ten decisions, buys no extra pass and resets no strike, and the one-extra-pass limit stays. Every altered or mixed form is refused at forwarding, relay and hook. The relay refuses, under the queue's write lock and before any audit line, a Chief answer to an ask it cannot confirm as still waiting, or one whose window expired during that check. Known limits: code never judges what a trim removes or notices one asked under another listed kind, which rest on Chief's charter and the job's rules; an ask can still end just after the recheck; and L64's limits on Chief's shell apply.

Guard test:

- `ANTI-REGRESSION: Chief answers the exact Repair-stop trim once per job at forwarding, relay and hook, and the ledger records it` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: Chief's answer to an ask that stopped waiting before the relay's lock is refused with nothing audited, charged or published` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: a Codex job's hook takes Chief's one trim and sets a second one aside` in `scripts/lib/owner-menu.test.mjs`
- `ANTI-REGRESSION: Chief's ordinary decisions are capped at 10 per job per window at forwarding and relay, counted per question by repository and card, one attempt per ask, a withdrawal excluded, an uncertain delivery counted, extra passes of both shapes left out, and a new window starting at zero` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: a job's hook sets aside a Chief answer that would take its job past 10 decisions in the window` in `scripts/lib/owner-menu.test.mjs`
- `ANTI-REGRESSION: a declared kind never makes a question Chief's: a permission or plan ask, a Coordinator ask, an owner approval, the marker answer, a delivery option on a Claude or Codex held menu, a mixed menu, a free-text answer, an unread checkout, a credential or control character and a purchase choice offering an owner-only option stay waiting for the owner at forwarding, relay and hook` in `scripts/lib/herdr-queue-chief.test.mjs`

## L80

PR / Card: #490

As an exception to L13, L64 and L67, Chief may accept a Claude Code job's disclosed `Untested:` gaps during an open
window. Both saved and published write-ups must qualify under L67 with `Failed: none` and `deferred=0`. The exact
single-select `AskUserQuestion` tab `Testing gaps` offers `Merge and accept these testing gaps` then `Park the card`
after restoration. Only the first choice qualifies. The question and final approval line must match the registered
job, pull request, head, review and disclosures. The answer costs one ordinary decision under L64 and appears in the
morning ledger. No other runtime, mixed menu or owner-only `Owner gaps` retry qualifies.

Sign-off alone does not exclude a card. The external writer refuses `show-me-first` and any guard-floor change
(including manifest membership), threat model or guard-loosening ledger change against pinned fetched `main`.
Tier 3 or higher settings changes need the owner's approval for the exact head and policy. The Home classifies enrolled
projects. The writer runs no product code, disables Git lazy fetching and replacement objects and finishes all slow
reads before the final lock. Unreadable evidence blocks the write. A covering owner or Chief approval stands.

The Queue invokes the writer once outside the job after delivery. Under a brief local lock the writer verifies
registration, the open window, exact question and answer, matching unwithdrawn audit, take and delivered Claude
receipt. No terminal may hold a newer or tied question for the same repository and card, even an ended one.
The writer checks expiry and the 20-second limit from the take before unlocking, then sends one
`fabraik/owner-deferral` status, `Chief accepted disclosed testing gaps at review <64 hex>`, and checks it by
readback even on a lost reply. No retry or rebase carry. Only that pull request, head and review qualify. L76
still applies. The hook waits at most 30 seconds after delivery for matching settlement. On failure or timeout
the job checks the verdict and asks the owner if the gaps still hold.

L64's shell limits apply. Independent review and Chief judge whether an untested gap outside the guard floor hides
a security defect or a finding that must be fixed under the Finding bar. A status request already in flight can
land after the window closes.

Guard test:

- `490 ANTI-REGRESSION: Claude gap relay and take` in `scripts/lib/herdr-queue-chief.test.mjs`
- `490 ANTI-REGRESSION: Chief writer eligibility` in `scripts/lib/owner-queue.test.mjs`
- `490 ANTI-REGRESSION: Chief writer final authority` in `scripts/lib/owner-queue.test.mjs`
- `490 ANTI-REGRESSION: Chief exact review only` in `scripts/lib/merge-evidence.test.mjs`
- `490 ANTI-REGRESSION: Chief exact merge only` in `scripts/lib/unsafe-git.test.mjs`
- `490 ANTI-REGRESSION: Installed Claude gap settlement` in `scripts/lib/owner-menu.test.mjs`

## L81

PR / Card: #701

As an exception to L13, L64 and the owner approval rule for deferrals in L65, Chief may approve a Claude Code
job's tracked deferrals during an open window. Only findings eligible for deferral qualify. Both the saved and
published reviews must contain the same single validated structured record, with at least one deferred finding
and no disclosed failure or testing gap. Except under [L84](#l84), each deferred entry must name a distinct
positive follow-up issue number other than the job's. Duplicate records and prose alone never qualify.
L65 still reserves mixed disclosures for the owner. L80 still requires zero deferrals for testing gaps.

The job's lone single-select `AskUserQuestion` tab `Deferral` must offer `Merge and defer these findings`,
`Run one more pass` and `Park the card` in that order after restoration. Only the first choice qualifies.
Other runtimes, mixed menus and the `Owner defer` retry stay with the owner. L64's audit, cap and shell limits
apply. The answer costs one ordinary decision. L80's checkout, change, marker, settings, delivery and settlement
checks apply, including the open window and the 20-second limit at the final lock. The external writer must
match the approval kind to the delivered question, including its final review line.

Before that lock, only on this route, the writer resolves the enrolled board if needed and checks each issue
live on GitHub. Its repository identity and number must match and its state must be `OPEN`. The complete project
item list, including archived items, must contain exactly one match for the project's owner and number with
`isArchived=false` and single-select `Status` set to `Backlog`. Missing, partial or ambiguous evidence blocks
the write. Chief judges whether each issue describes its finding. The checks apply at approval time only.
Merge does not reread the board and later moves do not revoke approval.

The writer uses the same `fabraik/owner-deferral` status with `Chief approved <N> tracked deferrals at review <64 hex>`
or `1 tracked deferral` for one. Readback must confirm Chief, count, pull request URL, head and review fingerprint.
Only that pull request, head, count and review qualify. No Chief approval carries across a rebase, even for an
identical change. L57 and L76 still govern owner carry. A write in flight can land after the window closes.
After failed or timed-out settlement the job checks the verdict and asks the owner if approval is still needed.

Guard test:

- `701 ANTI-REGRESSION: Claude deferral relay and take` in `scripts/lib/herdr-queue-chief.test.mjs`
- `701 ANTI-REGRESSION: Chief verifies every tracked follow-up` in `scripts/lib/owner-queue.test.mjs`
- `701 ANTI-REGRESSION: Chief tracked deferrals never carry` in `scripts/lib/merge-evidence.test.mjs`
- `701 ANTI-REGRESSION: Claude tracked deferral settlement` in `scripts/lib/owner-menu.test.mjs`

## L84

PR / Card: #762

As an exception to [L81](#l81), a Claude Code job may propose no ticket for one or more deferred findings
by setting each such entry's `followUp` to exactly `"accepted-wont-fix"`. The question must identify each
proposal. The marker grants no approval. Only the owner or Chief can accept it. All other L81 conditions
apply, including the open window and verified delivery for Chief. Protected findings remain nondeferrable.

Chief judges each proposal, keeps real defects in `Backlog` and gives each marked identifier and reason in the
morning digest's single rationale. The relay checks format and size. Doubt or insufficient space within 300
printable characters and a 2,048-byte decision record leaves the whole question to the owner.

The external writer skips issue checks only for marked entries. It resolves no board when all deferrals are
marked and verifies every numbered follow-up live in a mixed record. With any marker it writes
`Chief approved <N> structured deferrals at review <64 hex>` or `Chief approved 1 structured deferral at review <64 hex>`.
The count includes all deferred findings. Numbered-only records retain L81's tracked form. Readback and merge
require the matching form, count, pull request, exact head and review fingerprint. No Chief approval follows a rebase.

Guard test:

- `ANTI-REGRESSION: a full render writes the review findings record its Review totals come from` in `scripts/lib/job-evidence.test.mjs`
- `701 ANTI-REGRESSION: Claude deferral relay and take` in `scripts/lib/herdr-queue-chief.test.mjs`
- `762 ANTI-REGRESSION: Chief checks only numbered follow-ups` in `scripts/lib/owner-queue.test.mjs`
- `762 ANTI-REGRESSION: Chief accepted deferrals cover only the exact review` in `scripts/lib/merge-evidence.test.mjs`

## L85

PR / Card: #811

On card #811 the owner approved that the question text of every ask L64 or L78 lets Chief answer may contain plain line
feeds (U+000A), as L80 and L81 questions already may, at forwarding, relay and hook. Every other control character in the
question, NUL, carriage return, escape and the bidirectional controls included, any control character in a header, option
label or option description, and any credential match stay refused. An ordinary question with any line that ends on an
approval line stays the owner's. L64's and L78's other limits apply unchanged.

Guard test:

- `ANTI-REGRESSION: Chief answers an ordinary checkpoint whose question holds line feeds, and any other control character, a line feed outside the question, a credential, or a line that ends on an approval line keeps it the owner's at forwarding, relay and hook` in `scripts/lib/herdr-queue-chief.test.mjs`
- `a Chief relay through waiting-menu and answer-menu reaches the job's waiting hook as Chief's answer` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: a Codex job's held question takes a Chief answer only while its window is open and marks it as Chief's` in `scripts/lib/owner-menu.test.mjs`

## L86

PR / Card: #823

On card #823 the owner approved that Chief's eligibility in an open window follows a question's header and shape, not its
option wording. Beside the kinds L64 lists, Chief may answer tabs headed `B backlog`. A question of one single-choice tab
headed `B extra pass` or `B simplify` qualifies with 2 to 4 distinct options in any wording. This supersedes L64's exact
`B extra pass` template, L78's exact choices and order, and L78's refusal of altered forms as far as labels go. A
`B extra pass` or `B simplify` tab beside any other tab stays refused.

A job gets at most two `B extra pass` answers in all windows together, in place of the one-extra-pass limit L64 and L78
keep. For this cap a job is its repository, worktree and card, as before, so the same checkout reached through another path
spelling, such as a symlink, counts as another job. Every answer spends one whichever option Chief picks, a decision to
park included, as do an uncertain delivery, an answer the hook set aside, a legacy line and an earlier answer to the same
ask; a withdrawn one does not. Forwarding, relay and hook refuse a third, which stays with the owner. By written rule only
an answer that grants the round buys it, one named round whatever its label says; a decision to park, or an answer under
any other header, buys none, and the pass ledger cites the granting answer's ask ID. These answers stay outside L64's ten
decisions. `B backlog` answers count toward them. L78's one trim stays for `B simplify`. A trim that
needs a round outside its budget goes under `B extra pass` and is limited only by these two answers, so a job can get up
to three trims in all.

`B backlog` covers filing split or follow-up cards with Status `Backlog`, by written rule, and starts no new Repair stop
scopes.

Still refused to Chief by code: an `Owner` or unlisted header, a mixed or multi-select menu, every owner-only choice, an
approval line or version except as L80, L81 and L84 permit, a credential, and every control character L85 does not admit.

On card #823 the owner accepted these limits. Code reads the label a job puts on a question, not what the question means,
so it does not notice a guard, settings, deploy, release, money or `Ready` question asked under a Class-B label. It counts
Chief's answers, not the rounds a job runs, so it does not notice a round run without asking. It does not hold a filing to
`Backlog`. This fails open: written rules, Chief's judgement and later reviews are the only checks on these, and if they
miss one, the job goes ahead. L64's shell limits apply.

Guard test:

- `823 ANTI-REGRESSION: Chief answers repair-stop, plan-review and Backlog filing questions with natural option labels at relay and hook` in `scripts/lib/herdr-queue-chief.test.mjs`
- `823 ANTI-REGRESSION: a reworded or new Class-B menu is still refused for its count, a second tab, an owner-only choice, an approval line, a credential or a control character at relay and hook` in `scripts/lib/herdr-queue-chief.test.mjs`
- `823 ANTI-REGRESSION: Chief gives a job at most two extra-round answers in all windows, and a third is refused at forwarding, relay and hook` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: a Chief answer is audited before it is published and a job gets at most two extra-round answers` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: a declared kind never makes a question Chief's: a permission or plan ask, a Coordinator ask, an owner approval, the marker answer, a delivery option on a Claude or Codex held menu, a mixed menu, a free-text answer, an unread checkout, a credential or control character and a purchase choice offering an owner-only option stay waiting for the owner at forwarding, relay and hook` in `scripts/lib/herdr-queue-chief.test.mjs`
- `735 ANTI-REGRESSION: Claude refuses invalid coordinated job headers before Inbox publication` in `scripts/lib/owner-menu.test.mjs`
- `735 ANTI-REGRESSION: Codex refuses invalid coordinated job headers before Inbox publication` in `scripts/lib/owner-menu.test.mjs`
- `ANTI-REGRESSION: a job's hook takes a Chief answer only with an open window, its matching audit line and an unspent extra pass` in `scripts/lib/owner-menu.test.mjs`
