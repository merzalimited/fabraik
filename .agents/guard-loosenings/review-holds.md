# Guard loosenings: Review holds and merge evidence

The exact boundaries of the approved guard loosenings in this subsystem, indexed in
[the ledger](../GUARD-LOOSENINGS.md). Each boundary is the owner's approval as written and grants only what it states.

## L12

PR / Card: #951

On card #951 the owner approved clearing the review part of the `check` hold for routine `code` tier work
on the already-authorized dual-runtime route when the Claude Code primary reports a usage limit, a login failure or a
service interruption and a fresh independent Codex primary completes the review of the frozen final tree. The `board waits` judgement requires a settled review and a valid [Codex primary fallback](../../src/.agents/skills/resume/references/review-routes.md#codex-primary-fallback)
declaration. Before publication it reads the saved write-up. When judging an open pull request, it requires the same
valid declaration in the saved write-up and the published body. The judgement checks the shape of this account-controlled
declaration. The reviewer checks the underlying attempt and verdict. Sign-off, authorization, testing, required checks
and every other hold still apply.

Guard test:

- `ANTI-REGRESSION: evidenced Codex fallback clears only the routine review hold` in `scripts/lib/merge-evidence.test.mjs`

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

## L23

PR / Card: #1117

On card #1117 the owner approved that, in a repository other than the canonical one, an upstream
finding, which **Repair** in [the review reference](../../src/.agents/skills/resume/references/review-and-push.md) defines, holds no
merge once its card is on the canonical repository's board, where before it held `check` on every route as a true
finding left unfixed. These loosen sentences, not a guard: no count of the review line includes that finding, and `board waits` reads the line as before. A finding whose file would harm the repository once merged, one in a shared file that
differs from the release and one whose card is not on that board still hold as before.

Guard test:

- `ANTI-REGRESSION: a failed check, an untested check, a missing, duplicated, incomplete or unsettled review line, or a declared review route holds finished work under check` in `scripts/lib/merge-evidence.test.mjs` (pin only the unchanged judge)
- `ANTI-REGRESSION: a Not done section other than Nothing holds under beyond-card` in `scripts/lib/merge-evidence.test.mjs` (pin only the unchanged judge)
- Review cases: The sentences are checked in the review recorded in card #1117's pull request against one held and one let-through case. Let through: card #1110's shape, a released reader that accepts a record naming another address only when another service answers wrongly. Held: a released guard that refuses the repository's valid delivery under its current settings.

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

## L65

PR / Card: #486

On card #486 the owner approved that his recorded approval of a Herdr job's deferred findings also clears the `check` hold of each `Failed:` or `Untested:` line the write-up discloses, where before any such line other than `none` held `check` whatever he approved. The approval's review fingerprint covers those lines as written, so a later change to a disclosed line, a finding or the deferred count holds `check` and the guard refuses the merge or queue submission until he approves again; a body disclosing nothing keeps the fingerprint it had. A blank line, one an HTML comment changes, one after a line break other than a line feed and `Untested: run-before-merge` are never cleared by it, and the guard refuses a Herdr merge whose bodies disclose a line but defer no finding, whose deferring body lacks either line or leaves one blank, or which still reads `run-before-merge`. A value counts as blank only where it holds no letter, number, punctuation or symbol, so one made only of characters Unicode classes so but which display as blank, such as U+3164 or U+2800, is cleared as written; the owner accepted that limit. The job writes the question he answers, and nothing checks that it copies every disclosed line; an omission is a review finding. A deferral approval still needs at least one deferred finding, L67 bounds the approval of a review that defers nothing, and a job still never records either. An edit on the same head after the guard's last read before native enqueue is not judged again, since GitHub's enqueue pins the head and not the body; the job edits no body while its delivery runs and withdraws a queued entry before any body edit.

Guard test:

- `ANTI-REGRESSION: an owner's deferral approval clears disclosed Failed and Untested lines only where its fingerprint covers them` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: a Herdr merge of owner-deferred findings needs the owner's approval of that review at HEAD` in `scripts/lib/unsafe-git.test.mjs`

## L67

PR / Card: #522

On card #522 the owner approved that his one recorded approval of a Herdr job's disclosed testing gaps clears the `check` hold of each `Failed:` or `Untested:` line the write-up discloses where its review defers nothing, where before only an approval of at least one deferred finding cleared them. The approval is the `fabraik/owner-deferral` status `Owner accepted disclosed testing gaps at review <64 hex>` on HEAD, naming the pull request and the review fingerprint of L65, and it covers only that exact head: a rebase never carries it, unlike a deferral's, and a change to a disclosed line or to text from `## Review` down needs a fresh answer. The writer `node scripts/owner-queue.mjs approve-deferral --kind=testing-gaps --shown=<question text>` refuses a body that does not qualify, and a question whose disclosed lines differ from the body's, each listed once in body order. A body qualifies only where its raw lines beginning `Review:`, `Failed:` or `Untested:`, split at every line break, fenced code and HTML comments included, equal the guard's reading line for line, with one valid review line first in its `## Review` section, `rounds` at least 1 and `deferred` 0, both labels present, no blank disclosed value and no unclosed HTML comment. The guard now refuses every Herdr merge whose bodies defer nothing where such a raw line differs from its reading, naming the line's label and number but never its text until the job rewrites it, or which lack one valid review line in the Review section with `rounds` at least 1 and `deferred` 0, and refuses a merge of a body whose disclosures were all cleared after the approval, so a clear body reads the HEAD status once. A write-up with a raw line carrying `Primary review fallback:` or the Greptile owner skip anywhere, comments and fenced code included, at any tier, is never covered, which the owner accepted: that job clears its gaps or the owner merges by hand, and no review policy is read by the writer, the verdict or the guard on this route. The owner accepted three limits: (a) "unreadable" and "unbalanced" in the card mean the guard's own reading of the Review line; (b) his approval covers the plain text the Queue panel shows him, not how GitHub draws Markdown or HTML; (c) a body whose plain and parsed label lines differ has no approval route until the job rewrites the conflicting line. The Queue panel pick `Merge and accept these testing gaps` and the coordinator's relay of his own message record it, each passing the whole question drawn as `--shown`, from a question that offers no `Yes, deliver`; the guard refuses a job's own plainly written attempt with `a Herdr job never approves its own deferred findings: the owner does` and the Queue panel a job's own pick with `a Herdr job never approves its own testing gaps: the owner does`. The job never answers it. Chief may answer only under [L80](chief.md#l80). An edit on the same head after the guard's last read before native enqueue is not judged again, as L65 states.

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
- `ANTI-REGRESSION: the owner's one pick to accept testing gaps records the approval for the commit and review shown before the job is answered` in `scripts/lib/herdr-queue-approvals.test.mjs`
- `ANTI-REGRESSION: the owner's pick to accept testing gaps records only the whole question that was drawn` in `scripts/lib/herdr-queue-approvals.test.mjs`
- `ANTI-REGRESSION: an approving pick from a question that also offers Yes, deliver records nothing and answers nothing` in `scripts/lib/herdr-queue-approvals.test.mjs`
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

## L76

PR / Card: #702

On card #702 the owner approved that a malformed `fabraik/owner-deferral` status at HEAD no longer stops the verdict and the guard from accepting an approval of deferred findings that L57 carries to HEAD, where before it ended the read. Malformed means a trusted status reply for HEAD holding exactly one entry of that context, in state success, whose description is malformed, whose URL is present but not a pull request's, or whose approval of testing gaps names no pull request. The carried approval must meet every condition of L57 and cover the count and review fingerprint of each body judged, the saved write-up and the published one; otherwise the verdict stops and the guard refuses, naming the malformed status. A failed read, a reply that cannot be trusted, more than one entry, or a readable approval at HEAD naming another pull request still stops or holds as before. This grants no carry of an approval of testing gaps or of a settings approval, and no other merge permission.

Guard test:

- `ANTI-REGRESSION: a malformed deferral status at HEAD never masks a carried approval and is named where none covers the work` in `scripts/lib/merge-evidence.test.mjs`
- `ANTI-REGRESSION: a Herdr merge accepts a carried deferral approval only for the identical change in the same pull request` in `scripts/lib/unsafe-git.test.mjs`
