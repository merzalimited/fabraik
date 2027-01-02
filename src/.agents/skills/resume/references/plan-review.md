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
  native cloud review. Freeze the last reviewed plan before anyone revises it. For a coordinated Home project, each
  dispatch first takes **Security profile** in [home-job.md](home-job.md).

## Plan review rubric

Pre-build plan review is a blocking-only Design Gate. Round 0 gets an independent full review. Round 1 (the one
allowed revision check) checks only Round 0 blockers and damage introduced by the fix; a newly noticed pre-existing
defect counts only if it meets one of the five blocking classes below.

Apply the [Finding bar](review-and-push.md#6-verify-and-review) unchanged before grading each candidate. Classify every
true finding into one of two buckets:

| Bucket | Effect |
|---|---|
| `blocking` | Stops Build until fixed in the plan or settled by an `oracle` ruling. |
| `carry` | Non-blocking carry note passed to the builder and reconciled by the coordinating session against implementation evidence and the independent Final verdict before delivery; never triggers a plan revision. |

A finding may be `blocking` only where it proves one of these five defects:

1. A missed or altered acceptance criterion.
2. An infeasible approach, wrong architectural seam, or broken slice boundary.
3. Hard-to-undo or safety-floor harm, citing the full **Floor** in [review-and-push.md](review-and-push.md#6-verify-and-review) (including data loss, silent corruption, wrong numbers shown as real, unapproved money or cost, unsafe migrations, missing security evidence, unauthorized threat-model changes, or release defects).
4. A weakened guard, secret-custody defect, or violation of the plan's declared `Threat boundary`, calibrated to the project's `securityProfile` read from the original fetched base `.agents/factory-settings.json` (defaulting to `customer-product` when absent, and leaving affected guarantees open when unreadable or malformed) or, for a coordinated Home project, taken from the dispatch's **Security profile** line, as [home-job.md](home-job.md) says.
5. A protected promise with no observable expected result that could show it failing.

Unrequested work added beyond the card is deleted by the job without striking the scope or asking the owner. Every other
true observation (phrasing, fixture wiring, test filenames, cost-tier tweaks, non-floor hardening) is a `carry` note.

## Settling the plan

Plan review terminates in at most three technical judgment calls, with no extra passes and no owner stops for technical
disputes:

1. **Round 0 (full Design Gate review):** If zero `blocking` findings remain after verifying each candidate against the
   cited source, proceed to Build with any `carry` notes recorded in the pass ledger.
2. **Round 1 (one revision check):** Revise the plan for the Round 0 `blocking` findings and send only the blockers and
   revision diff back to `plan-reviewer`. If zero `blocking` findings remain, proceed to Build.
3. **Ruling (`oracle`):** If a `blocking` dispute, `Opposed findings` clash, or `Unsettled design` remains after Round 1,
   dispatch `oracle` once under Trigger 4 to pick the smallest compliant design or park the card to `Backlog` (never
   `Ready`) with one plain-language reason. An `oracle` ruling never waives a proven security, data-loss, or
   missing-acceptance-criterion blocker, and never takes an inline coordinator substitute if `oracle` caps out. A Plan
   ruling needs no further pre-build plan review because TDD and independent cross-family Final review verify the built
   code; Final review receives the ruling and disputed findings as context.

The three-step limit governs technical disputes; an owner-requested revision under [Plan approval](plan-approval.md)
still receives a plan review before Build. Reconcile every recorded `carry` note against real implementation evidence
and the independent Final verdict before delivery. Proceed to Build subject to the owner asks and approval in "4. Plan".

## Provable boundaries

Slices that add or change a control for a standing security guarantee, a guard, or a surface in the `security review`
row of the Surfaces table list under `Provable boundaries` each security guarantee the slice introduces or modifies.
Plans with no such slice omit the table and state `Provable boundaries: none (no guard or security-surface control
changed).` For each listed guarantee, name:

- **Input**: the trustworthy source that decides it. What is judged may be untrusted; the actor guarded against must
  not be able to change the decision by rewording it.
- **Pair**: one concrete case it accepts beside the nearest case it refuses.
- **Fallback**: what happens where the input is missing or leaves the case ambiguous.
- **Disproof**: a test that fails when the claim is false, or the observation where only a reader can judge it.

A listed guarantee missing any of these is narrowed to what its input can decide, or its design changes, before Build.

A heuristic that judges free text by its wording, a pattern or a model alike, is never the sole control for a mandatory
security guarantee, because one phrasing it misses breaks the guarantee. For such a guarantee it may only back up an
independent primary control that holds on every miss, with its limits documented in the plan and independent proof that
the primary control survives every miss. Where an independent primary control holds on every miss, no separate pre-build
owner approval prompt is required for the backup heuristic; any actual guard weakening or user-visible risk still goes to
the owner under `AGENTS.md`'s Owner gates.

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
