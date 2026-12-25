# Guard loosenings: Pre-push, Stop and CI gates

The exact boundaries of the approved guard loosenings in this subsystem, indexed in
[the ledger](../GUARD-LOOSENINGS.md). Each boundary is the owner's approval as written and grants only what it states.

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

## L28

PR / Card: #1201

On card #1201 the owner approved that a push runs lint only, where before the pre-push hook also ran the
script suite and refused a push whose suite failed. The required `test` check on GitHub runs the suite before a merge.

Guard test:

- `pre-push invokes installed lint exactly once, and no script suite, from the resolved root` in `scripts/lib/prepush.test.mjs`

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
start; [the enforcement guide](../../workflow/AI-WORKFLOW-enforcement.md#failure-modes) names that limit.

Guard test:

- `the resume skill and run references name the retained launcher command and fixed prompts` in `scripts/lib/pre-approved-run.test.mjs` (pins what the run references keep)

## L45

PR / Card: #1022, #1124

On card #1022 the owner approved removing private identities and adopter names from tracked test
data before publication. The shared-file name test no longer carries those exact literals. The standing ban on
consumer, owner and repository-specific names in shared files still applies. The private audit markers are
checked against the tracked tree for this card and the final publication scan belongs to #1124.

Guard test:

- None recorded

## L55

PR / Card: #351

On card #351 the owner approved that the required `test` check passes a ready pull request or merge group
targeting `main` that the lane engine judges route `inert` with `tree:lint:docs` as its only check, where before
every such change ran every shard. The engine, `src/scripts/lane.mjs` and `src/scripts/lib/`, comes through `git archive` from the fetched `main` commit and reads its
lane policy from that same commit, and the verdict must bind that commit and the tested commit, as [Which suites run
where](../../docs/TESTING-STRATEGY.md#6-which-suites-run-where) says. The fast path runs only on a tested commit built on the fetched `main`; a pull request merge or merge group whose first parent is not that `main`, a group stacked on an unmerged group included, takes the full suites, with `docs_check` required beside them because no shard does its work. A fast pass for any other route, any other base, an
engine or policy taken from the candidate or an unmerged group, or a verdict on another tree is a finding. A candidate
that edits `.github/workflows/tests.yml` still runs its own copy, as GitHub runs every `pull_request` and `merge_group`
workflow; this entry neither opens nor closes that route.

Guard test:

- `ANTI-REGRESSION: the inert fast path runs main's lane engine and reports inert only for a verdict that binds the pinned commits` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: the required test check passes the inert fast path only when docs_check succeeded and every shard was skipped` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: no suite job or suite step masks a failure with continue-on-error` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: the required test check refuses a full run whose owed documentation check did not succeed` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: the lane step fails when main moved and the comparison base cannot be read` in `scripts/lib/ci-gate.test.mjs`

## L59

PR / Card: #419

On card #419 the owner approved that the required `test` check passes a change made only of release notes
without any shard job, where before such a change ran every suite: both quality shards, which run `npm run lint`, the
site type check and the script suite, and the six installed shards are skipped, as on `suites=inert`. `reach` reports
`suites=notes` only where the lane engine and policy on fetched `main` judge the change route `release-notes`, bound to
main and the tested commit with every kind prose, and every path over the engine's own commit range is exactly
a stable release note, `docs/releases/v<major>.<minor>.<patch>.md`, in that case, with no subfolder and no prerelease suffix. It does so only on a tested commit whose first parent is that `main`; any other takes the full suites, with `docs_check` required beside them.
`docs_check` then runs the documentation lint and the
release builder on each note added or edited over that same range, excusing only a note whose copies at the range's base
and at the tested commit the builder both refuses as the older prose format, as item 1 of the [release-notes refusal list](../../docs/INSTALL-RELEASE-REFERENCE.md#release-notes-template) defines it; any other refusal, and an unreadable base or diff, fails it. The workflow file itself still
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
- `ANTI-REGRESSION: the required test check refuses a full run whose owed documentation check did not succeed` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: the lane step fails when main moved and the comparison base cannot be read` in `scripts/lib/ci-gate.test.mjs`

## L66

PR / Card: #509, PR #537

The name scan in `scripts/lib/repo-invariants.test.mjs` admits the exact lowercase phrase `supabase test db` in every shared file, so the shared run-log tools can recognise and name that supported pgTAP command, where before it refused the product name in any form. Every other spelling of the name, a `supabase/` path and the bare word stay refused. The owner decided this on card #509.

Guard test:

- `the name scan admits the supabase test db command and no other spelling of the product name` in `scripts/lib/repo-invariants.test.mjs`

## L70

PR / Card: #550

On the pull request route, `job-evidence` carries a check the `Pull request carry` block of `docs/TESTING-STRATEGY.md` names, read on the fetched `main` only, from an earlier head instead of requiring a fresh run on every head, where before it reused only an exact clean-head receipt or a supplied carry record. The carry holds only on lane route `code`, `light-code` or `sign-off`, on a clean tree, through the plain vector with no carry record, from a clean passing root receipt on an ancestor of the current head that descends from the job's merge base and on which the review runner recorded a seat launch. It is refused where a `voidedBy` path changed since that head, where the manifest's entries differ apart from their fingerprints, where a clean receipt of the check on the current head failed, where an applicable `requires` vector or a listed focused test lacks a clean passing root receipt on the current head, and after a rebase, under a carry record or after a review run by hand. The direct route and routes `inert` and `release-notes` never carry, and the existing `inert` and `releaseNotesExempt` rules keep their exact conditions. The required `test` check gates the merge. L6 bounds receipts, attempt files, outcomes and the evidence file, which a session able to write them can forge. The owner approved this on card #550.

Guard test:

- `ANTI-REGRESSION evaluateChecks judges a pull-request-carry check by fetched main's policy, with one reason per unmet condition` in `scripts/lib/job-evidence.test.mjs`
- `ANTI-REGRESSION pre-review: a baseline carry never hides a dirty tree, a dirty or failing suite receipt or a failed current-head receipt` in `scripts/lib/job-evidence.test.mjs`
- `ANTI-REGRESSION pre-review: fetched main's carry block keeps the script suite owed when the branch's strategy narrows it, and a malformed carry block is invalid input` in `scripts/lib/job-evidence.test.mjs`
- `ANTI-REGRESSION pre-review: a carry block only the branch's strategy holds carries nothing` in `scripts/lib/job-evidence.test.mjs`
- `ANTI-REGRESSION pre-review: document-only and release-notes-only changes keep their script-suite exemption with a carry block on fetched main` in `scripts/lib/job-evidence.test.mjs`
- `ANTI-REGRESSION review pair command: refuses to dispatch when HEAD moves after the pre-review check passed` in `scripts/lib/review-pair.test.mjs`

## L71

PR / Card: #377

On card #377 the owner approved that the starter workflow `fabraik init` writes passes the required `test` check on a ready pull request to `main` that the lane engine judges route `inert` with `npm run lint:docs` as its only check. The engine, `scripts/lane.mjs` and `scripts/lib/`, comes through `git archive` from the fetched `main` commit and reads its lane policy from that commit, and the verdict must bind that commit and the tested commit. The fast path runs only on a tested merge built on the fetched `main`; a merge whose first parent is not that `main` takes the full suites. A fast pass for any other route or base, an engine or policy taken from the candidate, or a verdict on another tree is a finding. This grants no other required-check permission.

Guard test:

- `ANTI-REGRESSION: the starter's inert fast path runs main's installed lane engine and reports inert only for a verdict that binds the pinned commits` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: the starter's required test check passes the inert fast path only when reach and docs_check succeeded and quality was skipped` in `scripts/lib/ci-gate.test.mjs`
- `ANTI-REGRESSION: the starter wires reach, quality, docs_check and test so the required check never skips` in `scripts/lib/ci-gate.test.mjs`
