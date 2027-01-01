# Plan review

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## Grounding before design and review

Before proposing a design, the architect or session planning the change follows these steps. Before judging the
plan, the plan-reviewer follows them independently. This includes work on the workflow itself.

1. Read Grounding in the project's `.agents/REPOSITORY.md` and the Architecture and Seams Map it points to, if
   present. With or without a map, read the relevant implementation and the authorities the profile names for
   the change, including each affected platform's native manuals.
2. Where a seat cannot access an authority directly, the session supplies the relevant source material for the
   seat to read within its existing permissions. If evidence is missing, name the missing read and what remains
   unverified. A plan's account of a capability cannot verify it.
3. Choose the tool for each part as "Publication and machinery" in `AGENTS.md` says, and extend an existing seam rather
   than build a second one beside it. Check the proposed approach against both in review.

## 4. Plan: the plan review

- The plan review runs the configured `plan-reviewer` of the other family: Claude-written plans go to Codex,
  Codex-written plans to Claude, through `cross-review` section 4. That pass runs only where **Cross-family
  authorization** in [review-and-push.md](review-and-push.md#6-verify-and-review) finds it authorized. When
  authorization is declined, the other family cannot be reached, a review fails or is capped, or
  the repository's settings file names one runtime, read [references/review-routes.md](review-routes.md)
  whole before the plan review runs again or another seat reviews the plan. In a cloud build, read "Reviews in a cloud
  build" in [references/cloud-build.md](cloud-build.md) before the plan review runs.
- Use [the plan dispatch instructions](../../cross-review/references/run-plan-review.md) on every route, including
  native cloud review. Freeze the last reviewed plan before anyone revises it.

## Plan review rubric

Round 0 and every replacement of the whole approach (including a fresh architect's design or the owner's smaller
design) get independent full review. Pass 1+ means a repair check. Apply all four lenses in the `plan-reviewer`
charter to open items, fixes and interactions they can affect across the full plan. Keep the checks on observer
discrimination, plausible mutations and the threat model.

Apply the [Finding bar](review-and-push.md#6-verify-and-review) unchanged before grading each finding.

| Severity | Effect |
|---|---|
| `blocking` | The plan cannot be implemented safely or feasibly as written. |
| `material` | The defect has consequential but bounded effects. |
| `minor` | A local correction suffices, such as fixing a test filename, selector or phrasing within the same test tier. |

Each finding carries two JSON booleans. Set `floor` true exactly where the Finding bar's **Floor** applies. Set
`recheck` true if any of these holds, false otherwise.

- The finding is `blocking` or `floor` is true.
- Its fix changes the architecture, a slice boundary, a seam or a state location.
- Its fix adds missing coverage of an acceptance criterion, or replaces an unsound strategy for verifying a criterion
  or a protected invariant. A strategy is unsound where its expected result contradicts what it verifies, or where only
  a different observer or oracle, not a local correction, would fail when that criterion or invariant is broken.
- Its fix removes a violation of the plan's declared `Threat boundary`, or changes a guard outcome.

A correction to test setup or assertion detail that meets none of these is `recheck: false`. Examples are a test
filename, mock wiring, a cost tier, wording, or a sharper local observer where the acceptance criterion and the strategy
that verifies it or the protected invariant stay sound.

On Pass 1+ include `origin` on every finding. Classify by cause wherever the defect appears. An unresolved prior
finding is `open`. Otherwise damage the revision introduced is `repair`, even in another slice. Any other newly
noticed defect that already existed is `late`, even beside an edit. Omit `origin` on full reviews.

## Settling the plan

For Plan alone this rubric replaces the seat-check test in **Repair**. The session verifies each finding against
the evidence and applies the triggers above to the actual fix. Raise `recheck` to true whenever a trigger holds or is
in doubt. Lower it only where the reviewer graded the finding neither `blocking` nor `floor` and the verified fix meets
no trigger, and record why in the pass ledger. Never change the reviewer's `severity` or `floor` to lower it. Use that
effective value for settlement and the [Repair stop](repair-stop.md). On a card requiring plan review, an
owner-requested revision itself always needs review, even without a finding.

Fix every true finding in the plan before Build. For `recheck: false`, check the fix directly against the cited
source and settle it without spending a pass. For `recheck: true`, keep it open until the reviewer confirms the
repair. Record each settlement with its evidence in the pass ledger and settled list. Once all true findings are
fixed and no required check remains open, Plan review clears even after Round 0. Proceed to Build subject to
the owner asks and approval in "4. Plan", including re-presentation after an owner-requested change.

## Provable boundaries

A rule that its input cannot decide sends every review back with another true counterexample. So every plan, the
session's own short plan included, lists under the heading `Provable boundaries` each claim that makes a hard
guarantee, such as "always" or "never", or that relies on an uncertain distinction. A plan with none says so in one
line. For each claim it names:

- **Input**: the trustworthy source that decides it. What is judged may be untrusted; the actor guarded against must
  not be able to change the decision by rewording it.
- **Pair**: one concrete case it accepts beside the nearest case it refuses.
- **Fallback**: what happens where the input is missing or leaves the case ambiguous.
- **Disproof**: a test that fails when the claim is false, or the observation where only a reader can judge it.

A claim missing any of these is narrowed to what its input can decide, or its design changes, before Build.

A heuristic that judges free text by its wording, a pattern or a model alike, is never the sole control for a mandatory
security guarantee, because one phrasing it misses breaks the guarantee. For such a guarantee it may only back up an
independent primary control that holds on every miss, and Build starts only once the card states the heuristic's limits
and which way it fails and the owner has approved both once, as the card states them. The owner's own pick of a card
that already states both is that approval. The card's place in `Ready`, or a start by a coordinator or a run, is not.
Where that approval is missing, or either detail has changed since, the session asks through the **Owner ask** of
"4. Plan" and records the answer on the card.

A hook that only catches the plainly written forms of a harm says so and claims no more. Wording a promise down never
narrows a mandatory guarantee: a control that must hold however a command is worded still must. Nothing here loosens
the rule below that output that may hold a credential stays withheld.

## Threat boundary and destructive automation

- **Threat boundary.** Every plan, the session's own short plan included, declares under the heading
  `Threat boundary` the actors it trusts, the adversaries it guards against and the authority each slice holds;
  commonly the owner's signed-in account and machine are trusted, and an untrusted product repository, accidental
  misconfiguration and an agent's own plain tool calls are the adversaries. The runtimes, models and services the
  **Owner questions** rule below names are authorized to receive project content within the limits it sets, and their
  output stays untrusted.
  Input validation and security findings are
  judged within it, and no boundary narrows a standing security guarantee in `AGENTS.md`. Ordinary diagnostics
  displayed only to the operator on the trusted machine, such as local file paths, local configuration values and raw
  tool error output known to hold no credential, are outside the secret-leak boundary and need no redaction. Output
  that may hold a credential stays withheld, and a copy that leaves that terminal, to GitHub, a review provider or
  elsewhere, follows its destination's rules.
- **Destructive automation.** New destructive automation, code that removes files, branches, worktrees, processes or
  records, whether it selects them or a caller names them, beyond what it created in the same run, always needs a card
  of its own and is never added to another card's plan or build, since it can remove what no review scoped it to. Its
  removal delegates to a native non-force primitive and keeps and reports any target it is unsure of, as closeout's
  plain `git worktree remove <exact-path>` of a verified helper does. A remedy that would need it names instead the
  smallest safe design that meets the card.
- **Owner questions.** A change adds or widens a consent, disclosure, confirmation or other owner question, or a
  confirmation step in the product, only as far as the card's own words, an owner gate in `AGENTS.md`, a standing
  security guarantee or a repository document at the job's base commit requires; asking in more cases than before
  widens it. One that nothing requires stops work the owner already approved. An owner's yes to a question that bundled
  such a prompt with other choices is not the card asking for it. A seat that believes a question is missing, where none
  of the four sources above requires it, suggests a follow-up `Backlog` card, and plans, builds and requires nothing for
  it.
  The owner's request and `.agents/factory-settings.json`, read as each setting's own rule says and never from the job's
  own edit, already authorize sending project content to the runtimes, models and services they name, but only within
  the payload and other limits of the route that sends it: a local session sends a cloud session its start message and
  what the owner gives, never an unsolicited diff. A send within those limits acts on no service beyond this project
  and is no privacy break. What a setting leaves off stays off: without `crossFamilyReview`, **Cross-family
  authorization** in [review-and-push.md](review-and-push.md#6-verify-and-review) still decides. This authorization
  covers no credential and no public or shared publication, and loosens no guard, owner gate or standing security
  guarantee.
