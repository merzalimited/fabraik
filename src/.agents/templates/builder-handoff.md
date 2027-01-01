<!--
Builder handoff template. Everything ABOVE the ---8<--- line is documentation; the prompt handed to the `builder` (or
`builder-max` / `builder-lite`) agent is everything BELOW it, every {{SLOT}} filled. On Claude Code the PreToolUse hook
.claude/hooks/check-builder-handoff.mjs blocks a handoff that lacks a Working directory, a real focused verification command or one of the three construction modes, whether or not this template was used.
Codex encrypts the dispatched prompt, so on Codex the coordinator saves the filled handoff as
.claude/worklog/handoffs/<task_name>.md in the job worktree and dispatches with that task_name; the hook
.codex/hooks/check-builder-handoff.mjs refuses the dispatch unless that file passes the same check, hands it to the
builder when the builder starts, and refuses every tool call of a builder thread it handed none to.

Why each line is load-bearing:
- Builders are capped at their turn budget with NO warning, so each handoff carries one coherent,
  independently verifiable claim, or the `strict-tdd` claims of one coherent slice that `resume`'s strict-construction
  reference lets one handoff share.
- The construction mode and its evidence are fixed before dispatch; a builder cannot select or downgrade them.
- Mutation-proofing by revert is the ORCHESTRATOR's convergence step; a builder capped mid-revert-cycle ships
  the mutated source.
- A builder's report is text to the orchestrator, so it can never display a screenshot to the owner.
- A result missing the literal sentinel line means the builder was CAPPED, not finished: `git diff` before
  touching the tree, and never resume a capped builder. The remaining work, including the capped builder's own
  checks and its report against every handoff item, goes to a fresh builder as a smaller slice; the session
  never finishes a capped slice or declares it done.
- A builder that hits consequential judgment mid-build STOPS AND ASKS instead of guessing.
- The stop condition never carries a line count: a builder stops for a file or step outside the approved plan and this
  handoff's bound file list (including its frozen test/evidence files), never for size.
- The builder checks that every labelled line below is present and filled before it edits, because a hook that is not
  trusted or cannot start does not run.

Each labelled value sits on its label's line. `Construction mode:` holds exactly one of `strict-tdd`,
`evidence-required` or `preservation` and nothing else: the reasoning belongs in the plan, and a slice that needs
two modes is two handoffs.

Use the evidence block to freeze each new or affected test's file, full title, cost tier, fixture, and protected
behaviour before dispatch (`test-only` handoff for `strict-tdd` claims; normal builder handoff for `evidence-required`
and `preservation` claims). Include their exact selections in the implementation handoff's `Focused verification command:` line. Combine selections in one command where possible: repeated `--exact-test` titles for `node --test`, or the runner's
native selector otherwise. Use a fail-loud sequence of focused commands otherwise. Include
each test once among them. Outside a test-only stage and the last slice, the command then runs, once each, the whole
test files of the slice's green checks the `tdd` skill defines before its commit; a selected test may run again there, and its exact
selection stays its evidence receipt. For strict work, include these selections in the implementation handoff only.

`docs/TESTING-STRATEGY.md` owns evidence admissions, focused selection and reporting; `resume` under "5. Build"
owns staged dispatch. For strict work, use the existing plan, files, evidence and stop fields to declare either
the test-only stage or the implementation stage. The former names independently grounded expectations and expected
red; the latter carries the coordinator-validated red receipt and frozen test contract. Expected-red and stopped
reports state their actual on-disk state; `fixed` is reserved for completed implementation.

A `strict-tdd` handoff carries exactly one `Stage:` line holding `test-only` or `implementation`, and a handoff
shared by a slice's `strict-tdd` claims names every claim on its `Claim:` line. An implementation
handoff also carries one `Frozen test: <file> :: <full title>` line per frozen test and one or more
`Red receipt:` lines, each a failing run-log receipt copied whole from the job worktree's run log, without the
indented `reasons:` line under it, together naming every frozen test. The coordinator records these lines and reads
each receipt from the run log before it dispatches the implementation; no hook checks them. A hook checks only
`Working directory:`, `Focused verification command:` and `Construction mode:`.
-->
---8<---
Slice: {{SLICE_TITLE}}
Claim: {{CLAIM}}
Construction mode: {{CONSTRUCTION_MODE}}
Working directory: {{WORKTREE_ROOT}}

Approved plan for this slice (do not re-plan or re-scope):
{{PLAN}}

Files to edit for this claim:
{{FILES}}

Evidence that lands with this claim:
{{TEST}}

Observer: {{OBSERVER}}
Independent oracle: {{INDEPENDENT_ORACLE}}
Focused verification command: {{FOCUSED_TEST_COMMAND}}
Stop condition: {{STOP_CONDITION}}

Standing contract:
- Work only in the working directory above. Run the focused verification command; outside a test-only stage, it
  and lint are this slice's checks before its commit. The orchestrator runs the full suite once, on the clean committed review
  head.
- Where `Working directory:` reads `isolated worktree from <commit>`, your working directory is the worktree the
  runtime created for this dispatch: before any edit, confirm that `pwd` prints a path under
  `.claude/worktrees/agent-` and that `git rev-parse HEAD` prints that commit; otherwise edit nothing and stop,
  reporting both. Then run `ln -s <path> node_modules` with the job worktree's `node_modules` path the handoff names,
  never `npm ci` or `npm install`. As the last step before you report, run `unlink node_modules` only if
  `readlink node_modules` still prints that path, so anything that replaced the link stays, and leave no other file
  git ignores apart from your run log.
- Log each focused check through `node scripts/run-log.mjs`. Verify and report each intended test's result,
  including every affected existing test, and the executed count under `docs/TESTING-STRATEGY.md`'s selection
  and executed-evidence rule. Cite the approved requirement for any intentional change to an expected result
  in the builder report.
- If the runtime refuses the focused command as git it cannot verify, rerun it in the form
  `docs/TESTING-STRATEGY.md` names for a job worktree; never rename the file or leave it out of the run.
- Follow the construction mode and declared stage exactly; you cannot select, reinterpret, or downgrade them.
  Stop for coordinator classification of a newly distinct safeguard or revalidation of an incorrect oracle;
  change a validated test contract only through an explicit revised handoff.
- Stop and ask instead of guessing: on ambiguity about scope or acceptance, a discovery the plan did not
  anticipate, or a conflict between this handoff and the observed code, stop with the specific question, the
  evidence, and your exact on-disk state, then end with the state line below. A mechanical choice the plan
  already bounds is yours to make.
- Mutation-proofing by revert is the orchestrator's convergence step, never yours.
- You cannot show the owner a screenshot; report what you verified and how.
- Do not commit or push.
- End your report with `final on-disk state = expected red` for a completed test-only stage, `final on-disk state = fixed`
  for completed implementation, or exactly the stopped state you left. Report required lint and focused outcomes
  truthfully; an authorized expected-red result is not a claim of green implementation.
