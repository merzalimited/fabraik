# Review and push

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## 6. Verify and review

- **Visual work.** Read [references/visual.md](visual.md) whole before driving any visual work.
- Run every check the Surfaces table's rows name for a surface the diff touches.
- Before dispatching any review pass, settle convergence on the clean committed review head with
  `node scripts/job-evidence.mjs --checks-only` under [Receipt reuse](deliver.md#receipt-reuse).
- **Chronology audit.** Before dispatching the review, and again for each `strict-tdd` review repair before its first
  repair pass by a reviewer seat or its settlement by the session, whichever comes first, audit each `strict-tdd` claim as **Chronology audit** in
  [references/strict-construction.md](strict-construction.md) says, read whole first.
- Before dispatching the review, file every card the acceptance criteria require, in this repository or another, as
  the `to-tickets` skill says. A card that can only be filed after the merge, such as one that must cite the merge
  commit, is named under **Not done** in the pull request body as closeout's to file.
- The selected tier's required reviews cover the final tree, at the tier two questions choose. Both are asked of every
  change: can it be undone, and how far does the damage reach if it is wrong. Each repository says what the two questions mean for it in
  the `hard to undo` and `wide reach` rows of its Surfaces table.
  - **Hard to undo** is judged looking forward: once the change is published or adopted, could it be put right by a
    known correction under the repository's own control? A change that could not is hard to undo, and the
    `hard to undo` row names what could not, which in one repository or another is a release, a GitHub setting or
    ruleset, a data migration, a leaked secret, or anything an adopter would have to repair itself. That git can
    revert the commit never makes a change easy to undo. That an adopter has already copied it never makes one hard
    to undo, because at review time none has.
  - **Wide reach** is a shared file, which is a file the manifest lists, or a file that directs every later session in
    the repository, which the `wide reach` row names.
  - **Find out first.** Not knowing what a change affects is settled by finding out, and is never itself a reason for
    a heavier tier. The session works out what the change affects and acts in proportion to that, so the heavier
    course is a conclusion from what it found and never a default for not having looked. For the two questions it
    reads the diff, establishes what each changed file is and what depends on it, and answers from the two
    definitions above, which decide where a row is silent.
  - **A mixed change** is one whose parts answer the two questions differently; a part is the changed files that
    answer both alike. The session lists the parts from the diff, answers both questions for each part on its own,
    and states which part sets the tier and why, in the pull request body's `Undo:` and `Reach:` lines: the change
    takes the tier of the part that takes the heaviest, and a part the guard rule below names takes `sign-off` as
    that rule says. Answers are never added across parts: one part that is hard to undo and another that is wide in
    reach make a `sign-off` change only where a single part is both. The required reviews still cover the whole
    final tree, at that tier, because a reviewer shown one part cannot see what the parts do to each other and
    the external review, where the add-on is on, reads a whole pull request. The `document` tier keeps its anchor, the
    lane route of the whole change, and line count never lowers a tier.
- The two answers choose one of three tiers, each recorded in the review line under its name.
  - **`document`: the session reviews its own work.** The lightest tier is anchored, never judged: it is exactly a
    change whose lane route is `inert` or `seat-only`. `node scripts/job-evidence.mjs`, run as [deliver.md](deliver.md)
    says, computes the route with the lane engine and policy on the fetched `main`, a Home job's from its Home's locked
    release and fetched `main`, or from the engine on that `main` where the Home holds no lock, never the job's own copy; it prints `Lane:` with the route, the commits, the policy and
    any release it judged, and refuses a `--tier` below that route. Routes `inert` and `seat-only` are this tier;
    `code`, `release-notes`, `sign-off`, `no-op` and an unavailable lane are not. A change to
    `.agents/factory-settings.json` is never this tier. Route `release-notes`, a change whose every changed path is in
    the lane policy's `releaseNotes` locations, takes the `code` tier with one primary pass and no supplemental pass, run
    as [references/review-routes.md](review-routes.md) says for it. The session makes a change itself under route
    `inert` only, and only where the reviewed plan fixes its every path, mode and byte; any other route on the committed
    result sends the slice to a builder seat at the tier that route gives. The guard rule below and the `sign-off` tier
    win over the route. A refusal from the gate at deliver sends the change to the pull request route at the tier its
    route gives. The lane engine's route `seat-only` is a **setting-only seat change**, the one change to a shared file that stays at this tier. A
    seat change is setting-only when each changed seat file differs only in model, effort or turn-limit lines of its
    settings block (`model`, `effort` or `maxTurns` in a Claude seat's frontmatter, changed, added or removed; `model`
    or `model_reasoning_effort` above a Codex seat's `developer_instructions`, changed in value only), and the manifest
    differs only in the hash recorded for each such file.
  - **`code`: cross-family review.** Every other change below the `sign-off` tier: one easy to undo but wide in reach,
    one hard to undo but narrow in reach, and one easy to undo and narrow in reach whose route is not `inert` or `seat-only`, so a
    small test in a file only one repository has is reviewed here. `AGENTS.md`, `CLAUDE.md`, `.agents/REPOSITORY.md`,
    the rules, skills and every other seat-file change (instructions, tools, permissions, or any other line) are
    included. On the normal authorized dual-runtime route, the other family's configured `reviewer` and
    `reviewer-supplemental` independently review the same frozen code and requirements through `cross-review`.
    An instruction that misreads a gate has cost more than most code. When authorization is declined, the other
    family's primary seat cannot be reached, only the supplemental pass is unavailable, or the repository's settings
    file names one runtime, read [references/review-routes.md](review-routes.md) whole before continuing.
    In a cloud build, read "Reviews in a cloud build" in [references/cloud-build.md](cloud-build.md) before
    any review runs.
    **Cross-family authorization.** A pass sent to the other family, the plan review of "4. Plan" included, gives that
    family's provider the code it reads, the diff, the plan and the card with its comments, so it runs only on the
    owner's authorization. Read it on the fetched `main` with the two commands "4. Plan" uses for plan approval: it is
    recorded only where the file is one JSON object holding `"crossFamilyReview": true`. No settings file, no such
    key, or a `runtimes` list naming both without it records none; a command that fails, a file that is not one JSON
    object or any other value leaves it unknown, which is never recorded, and the owner is told what the commands
    printed. Where it is recorded the pass runs with no owner question. Where it is not, nothing goes to the other
    family until the owner answers one plain-language question saying what the pass would share and that adding
    `"crossFamilyReview": true` to the settings file records the authorization for later jobs. A yes covers this job's
    cross-family passes; a no runs the same charter on this family's own seat, and the pull request body records that
    cross-family review was not authorized and the cross-family gate therefore not met. The authorization is no push
    authorisation or other approval and answers no permission prompt of either runtime or the operating system.
  - **`sign-off`: cross-family review, then the external review where the add-on is on.** A change that is both hard
    to undo and wide in reach: the same required cross-family reviews, their unavailability routes included, then, in a repository
    that has turned the external review add-on on, the external review on the draft in section 8. In a repository with
    the add-on off those reviews are the whole of this tier: nothing further is requested or waited for, and the six-field
    review line is the record of it. Where the other family is unavailable or the repository runs one runtime, read
    [references/review-routes.md](review-routes.md) whole before this tier's first pass runs on this family's
    seat.
    In a cloud build, read "Reviews in a cloud build" in [references/cloud-build.md](cloud-build.md) before
    this tier's first pass runs.
- **The external review add-on (optional).** An additional independent review of a `sign-off` tier change by an outside
  review service, requested on the draft pull request. It is off unless the repository's settings file holds
  `"greptile": true`. Read the setting on the fetched `main`, never from the files of the job, so a job cannot switch
  its own review off: the two commands Plan approval gives under "4. Plan" print the file. Read it again after the
  rebase in section 8, step 1, and after any later rebase there, each time on the `main` that rebase used, and deliver
  under the latest reading: a setting turned on in `main` since an earlier reading then counts. The add-on is off where
  the repository has no settings file, or where the file is one JSON object that holds no `greptile` key or holds
  `false`. It is on where the file holds `"greptile": true`. A command that fails, a file that is not one JSON object,
  any other value, or a key spelt nearly like it leaves the setting unknown, which is never off: open no pull request
  for a `sign-off` tier change and tell the owner what the commands printed. Where the add-on is on, the `greptile`
  skill owns every other rule of the review: the pool it is metered from, the allowance read before a request, how
  each thread is settled, whether a review still stands after a rebase, and when an attempt counts as unavailable.
  The `shared-files` skill says how a repository turns the add-on on or off, and a job that changes the setting
  reads that rule whole before it opens its draft.
- A guard keeps the heaviest tier in both directions. The rule covers a guard, which is a hook, a permission rule or a
  ruleset that refuses an action, a gate a guard runs, and its classifier, with every surface in the Surfaces table's
  `sign-off` row: a change to any of them is `sign-off` tier whether it loosens or tightens and whatever the two
  answers or the lane route give, so a one-line change there is `sign-off` tier, except that adding or removing a case an accident-catcher reads, where it guards none of the harms the first standing security guarantee in `AGENTS.md` keeps strict, takes the `code` tier. The manifest is in this rule by
  what an entry names: adding or removing the entry of a guard, a gate, a classifier or a hook configuration is a
  change to that guard, while a hash line re-recorded for a file the same change edits takes that file's tier;
  [shared-files](../../shared-files/SKILL.md#canonical-recording) owns recording. A guard that has no file, a ruleset or other
  GitHub setting, is changed only with its read-back: before the change the owner signs off the planned state; after it, the commit that records the
  applied state in the repository's record carries the setting read through `gh api`, bypass list included, and that
  commit is the diff the `sign-off` tier reviews, whatever the gate says of its paths.
- `security-reviewer` only when a change widens a surface in the Surfaces table's `security review` row; in a release
  update only an adopter part counts, as **Release update in an adopting repository** below says. Follow
  [Security review](review-routes.md#security-review) for its start beside the review pass, the cross-family dispatch,
  fallback and result record.
  The seat owns bounded location lookups.
- Under `## Merge Danger`, the pull request body records both answers and why: a line beginning `Undo:` that reads
  `easy` or `hard` with one sentence of reason, a line beginning `Reach:` that reads `narrow` or `wide` with one
  sentence of reason, and one sentence more where the gate's exit, the guard rule or the release-notes one-pass
  admission set the tier. For a mixed change
  the two lines give the answers of the part that set the tier, each reason names that part, and one sentence more
  says what the other parts take; where two parts take the same heaviest tier, either is the part named. An external
  review not requested, on tier grounds or because the add-on is off, is neither `UNAVAILABLE` nor a clean review.
- **Finding bar.** A candidate is true only where evidence shows the change causes a concrete wrong action, a wrong
  result or a broken written rule; a false one goes in `dismissed` with its reason. A true one is a finding where the
  floor or the materiality bar makes it one, or it is dead or unreachable code or an orphaned import the change adds or leaves behind, and is otherwise advisory.
  - **Floor**, whatever the likelihood: security, authentication, authorization, privacy, secret custody, a guard
    loosening, money, billing or payments, data loss, silent corruption, an honesty invariant (a wrong or uncomputed
    number shown as real), a broken acceptance criterion, or a part whose `Undo:` is hard or on a `sign-off` surface.
    Money and honesty grounds exclude only final-display rounding of non-transactional analytics or estimates with a
    demonstrably unrealistic trigger and no card precision breach.
  - **Materiality bar**, elsewhere: a realistic trigger in real use or a credible failure, and real harm; a wide
    `Reach:` enlarges harm, never replaces the trigger. A contrived precondition chain, a benign fallback or a
    trivial-reach edge case is advisory. In documentation and release notes, unlike an instruction document, real harm
    is a wrong command or flag, lost settings or data, a broken upgrade path, guard or security step, or a false safety
    or compatibility promise.
  - A summary that only explains and links the manual owning its rule is no finding for omitting an edge-case
    precondition that manual holds, unless it contradicts it or promises false safety or compatibility; an instruction
    telling its reader what to do is no such summary. Support for a record shape the changed code never writes is work
    beyond the card unless the card or local coding standards name it; accepting one as valid is a true finding.
- **Repair.** For paired dispatches, wait for the `cross-review` barrier before settling findings. Deduplicate and prove or refute
  the findings. A false item in any bucket is dismissed with its reason, as below. A true item keeps its seat's bucket, so the session never downgrades a finding itself: a verdict that files a true item in the wrong bucket against the **Finding bar** is malformed and rerun on the same frozen inputs. An advisory item starts no repair, pass, plan revision or deferral, counts in no review-line field and is not **Not done**; the pull request Summary lists it under `**Accepted trade-offs**`, or a `Backlog` card takes it. A finding the floor names is never deferred, as the **Repair stop** says. In a repository other than the canonical one the manifest names, a true finding whose only fix changes
  a shared file's released bytes, never a seat value the seat settings file names or `AGENTS.md` outside its shared
  region, is filed in the canonical repository where the session can file it, as `to-tickets` step 6 says for a card
  for another repository, or matched to an open card there that already holds it, and what the session writes there
  describes the released file's defect alone, with nothing of this repository's own, such as a secret, a log or a
  private detail. The finding is an upstream finding where that card is on the canonical repository's board, a receipt
  of `check` at the final head that names no `--target` other than `.` reads `tree=clean` and reports the drift category
  healthy, and nothing else the pull request changes causes the finding or relies on what it breaks. It is never an
  upstream finding where the **Finding bar**'s floor names it, or where the file, merged at the final head, would harm this repository under the settings in force when
  it merges, with no further fault, such as by exposing its secrets, bypassing its checks or refusing its valid
  delivery; where the head moves after the review, the session judges this again at the final head before pushing it. An
  upstream finding is settled and holds no merge: the Review findings block names its card's link, no count of the
  review line includes it, and **Not done** does not name it; any other such finding is named under **Not done** and
  goes to the owner as a plain-language decision, and the owner may set it aside as deferred where the **Repair stop**
  allows. Fix each other true finding by the cheapest valid fix it names. A wording finding is fixed by shortening the
  claim and linking the rule's owning home, never by adding inline caveats, and a claim whose wording still fails after
  two fixes is simplified, never patched again. A wrong fact, or text that must match another record exactly, is
  corrected against its source. A true finding whose every fix costs more than it is worth goes to the owner as a
  plain-language decision, and the owner may set it aside as deferred where the **Repair stop** allows; a finding is
  dismissed, with a reason, only when it is false or when the first standing security guarantee in `AGENTS.md` calls it
  a known limit of an accident-catcher. A repair pass by a reviewer seat, the
  same reviewer with its context intact where it can be reached, runs for a repair that adds behaviour no test covers,
  changes a guard the guard rule above names or a surface in the Surfaces table's `security review` row, or, in release
  notes, materially changes what the reader must run, what a guard requires or what safety or compatibility the notes
  promise, removing the sole statement of a required step included, and for no other repair; a passing test or a
  checked source never settles such a repair without that pass. That pass is given the last reviewed commit, the repair's head commit
  and the behaviours the repair can affect, and judges the repair against those, never the whole job afresh; no third
  full review follows the paired initial passes. The session settles every other repair itself against its source or a
  passing test: a wording fix that cuts and links, in release notes too: shortening a sentence, deleting a redundant
  one or replacing inline text with a pointer to the manual that owns it, a factual correction it checks against the
  source, and a code fix a test proves. It records each settlement in the pull request body's Review findings block, naming the source or test
  and the head it checked. That record covers that head, once every repair up to it is settled and any reviewer pass one
  needs has run, wherever a rule reads the commit a review covered, a `Reviewed commit:` line included; it is no seat
  verdict and adds no round. Record the review in the pull request body's review line, in the format the Review section
  of [the pull request template](../../../../.github/pull_request_template.md) specifies.
- **Repair stop.** Before any Final review or repair pass, read [repair-stop.md](repair-stop.md) whole and follow it.
- **Release update in an adopting repository.** Read [references/release-update.md](release-update.md) whole
  before planning, choosing the tier of, or reviewing a release update in an adopting repository.

## 7. Push authorisation (owner gate two)

Write the pull request body with the vendored `pr` skill: read `.agents/skills/pr/SKILL.md`, fill
`.github/pull_request_template.md` as the body under the Which template wins rule below, and save it as the Saved
write-up rule says. Then judge it as [merge-on-evidence.md](merge-on-evidence.md) says, read whole first: work that
merges on its evidence goes to section 8 unasked, and work that waits moves to `Awaiting push`, with
`node scripts/board-move.mjs <issue> "Awaiting push"`, and its decision card goes to the owner as the Chat presentation
rule says. A card with a declared check takes the pull request route under
[Run before merge](merge-on-evidence.md#run-before-merge). On the direct route section 8 describes, the filled body
becomes the squash commit's message, since there is no pull request
to hold it. The job's own `Closes #<issue>` line is the only closing word in a pull request body or a
direct-route commit message: GitHub closes, as completed, any issue whose link follows close, fix or resolve in any
tense, another repository's `owner/repo#N` included. Every other mention, such as the
canonical repository's card for a deferred finding, which `to-tickets` step 6 says how to file, keeps those words
from directly before its link. The owner's yes, or any instruction to push, approves the card and covers every step of section 8: the
push, the draft pull request, the comments that request the external review where the add-on is on, repairs on the same
branch within the **Repair stop**, rebasing onto `main`, marking ready, and submitting the merge. Nothing in section 8 stops to ask again, except for a
material limit the card did not carry, as the Chat presentation rule says, or for the question the **Repair stop** asks; a public comment there is delivery, not a
new action. A coordinated Herdr job asks no such yes: it judges, waits and
delivers as [the merge route](herdr-job.md#the-merge-route) says. Push only after it, or where the work merges on its evidence.

**Chat presentation.** The owner answers a decision card, never the whole body. Apply the outcome-reporting rule in
`AGENTS.md`. The card's sentences are copied from the filled body, never reworded: where one does not stand alone, the
body's sentence is rewritten and saved, then copied. Length follows risk: only block 3 grows, there is no word limit,
and no real limit is dropped to keep a card short. The body's `Decision card` block holds blocks 1 to 5, and chat shows
that block as saved, with any screenshot inline, then blocks 6 and 7.

1. **What changes for you:** the Summary's opening sentences.
2. **Screenshot:** each screenshot the Evidence shows, or the line `no visual change`. In the saved block it reads
   `screenshots under Evidence` or `no visual change`.
3. **What a yes accepts:** any Summary `**Taste calls I made**` and Not done `**Needs your ears**` lists whole, then
   the opening sentence of every other Not done item in the body's order, then how the review ran where Review
   carries a declaration. Copy ordinary declarations whole. For a [Codex](review-routes.md#codex-primary-fallback),
   [Claude Code](review-routes.md#claude-code-primary-fallback) or
   [Antigravity](review-routes.md#antigravity-claude-fallback) primary fallback, write a standalone sentence in Review
   findings identifying who completed the review and which family was unavailable and why.
   For an [owner-approved](review-routes.md#owner-approved-primary-fallback) one, the sentence also says the owner
   approved it, or that `autoReviewFallback` on the governing `main` did.
   Copy that sentence verbatim into this block. Keep the structured fallback line only in its declaration slot.
   Where nothing else fills this block, write `Nothing`.
4. **Risk:** the `Undo:` and `Reach:` lines whole, with any sentence that follows them.
5. **Checks:** the Evidence's `Passed:`, `Failed:` and `Untested:` lines whole. `Untested:` names only applicable
   checks with no result for the merging head, and Not done each test the testing strategy lets skip on a platform
   lacking the facility it tests, as the `check` contract in [merge-on-evidence.md](merge-on-evidence.md) says. For a
   declared check, name the pending check in plain language and mirror the summaries as
   [Run before merge](merge-on-evidence.md#run-before-merge) says.
6. **Full write-up:** the saved `body.md`'s path, or the pull request's address only where that pull request's body
   already is the saved write-up, that the owner can ask to see it here, and the log's path or link.
7. **The question,** which asks for a yes, the change the owner wants, or a no, and says the answer goes to the session
   that delivers it. It says what a yes does: it approves this card, whatever wait reason held it, and, in plain words, the
   delivery section 8 then runs. A change merges without being shown again only where the fix path of
   [owner-answer.md](owner-answer.md) admits it.

The card never copies or quotes the review line, a `Reviewed commit:` or `Run-before-merge:` line, the
`Closes #<issue>` line or the carried-receipt lines: what reads them takes a second copy in the body for an error. An owner who asks sees the saved `body.md` in chat,
whole, collapsed sections included, before any push; asking is no answer. Keep the GitHub body in the repository
template's format.

A material limit missing from the card has not been accepted. Whoever finds one tells the owner at once what the card
left out. Before the merge the session takes nothing further in section 8 until the owner answers, with
`gh pr ready <pr> --undo` where the pull request is already ready; after the merge the owner decides what follows.

**Compose the evidence.** Use [Evidence for publication](deliver.md#evidence-for-publication) before saving the
write-up and when a delivery head change needs fresh evidence. Copy the rendered `Reviewed commit:` and approved
raw receipts into the template. With full rendering, insert the one visible `Review:` line and validated seat and
usage lines. With evidence-only rendering, retain the authorized Review record. For a coordinator-settled repair,
keep each settlement's source or passing test and covered head in Review findings, with no added seat round.
For a carried review, keep the `Review carried from:` line and the earlier record as the
[merge route](herdr-job.md#the-merge-route) says. Recheck the assembled body with the applicable
[publication checks](merge-on-evidence.md).

**Saved write-up.** Before the judgement and any question, every job saves its review folder, `.claude/worklog/job_<card>-review-<head>/`,
`<head>` being what `git rev-parse HEAD` prints: the filled body as `body.md` and each screenshot its Evidence shows as
`screenshot-<n>`, keeping its extension. Its Evidence may also carry the optional `Recommendation:`, `Look at:` and
`Before and after:` lines, which name the screenshots by those numbers and are written as
[the template](../../../../.github/pull_request_template.md) says. In a Home job the folder is `<home>/.claude/worklog/<name>/job_<card>-review-<head>/`, `<head>` being what
`git -C <worktree> rev-parse HEAD` prints; `git hash-object` takes those absolute paths, and the HEAD and
`git status` checks run as `git -C <worktree>`. A save that fails is a stop. The card is shown from that saved body, and on a
yes that body is the approved body. A yes holds only for what it was shown from, whose identity is what `git hash-object
--no-filters -- <folder>/body.md <folder>/<each screenshot, in numeric order>` prints in the job's worktree, one line
per file. On showing the card the session prints `<head>` and that identity in the owner's chat and writes the identity
to `shown-hash` in that folder. Before section 8 begins `git rev-parse HEAD` must print `<head>`, `git status
--porcelain --untracked-files=normal` must print nothing and the same command must print the identity shown: the session
that showed the card compares it with `shown-hash`, a coordinator that showed a job whose named session still runs
compares it with the identity it printed, and a coordinator acting on a queue panel answer compares it with the identity that
answer names; neither of the last two reads `shown-hash`, which a card shown again at the same head rewrites. Otherwise
the yes does not count: save again and show the card again.

**Owner answer.** How the owner's answer reaches the session that delivers a waiting card, the fix path and who acts
on it, is in [references/owner-answer.md](owner-answer.md), read whole before a session acts on an answer.

**Which template wins.** The `pr` skill carries a template of its own and never reads the repository's. Wherever
the two differ, `.github/pull_request_template.md` wins: it decides which sections and lines the body has, their
order, their labels, which of them sit in a collapsed section, when the Summary carries a picture and the writing rules
its comments give, and the skill decides the rest of how the Summary, Evidence and Merge Danger sections are written.
Keep the rendered and authored evidence, **Not done** and the `Closes #<issue>` line in their template slots.
Record the two answers of section 6 once, as the `Undo:` and
`Reach:` lines under `## Merge Danger`, answered by section 6's definitions, and never again under the skill's own
labels, Door and Blast Radius. A pull request a scheduled routine opens is written with the skill under this same rule,
with the `## Pull request body` section of that routine's manual standing where the template stands.

**Per-card attention.** Its rules are in [references/runs.md](runs.md), read as **Run triggers** under "Before intake" says.
