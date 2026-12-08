# Tester

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## 5. Build: the tester

- A job changes code unless every file it changes is documentation. Once a slice is committed whose claim changes a
  protected invariant, as the repository's testing strategy defines one, or whose test's discrimination is genuinely in
  doubt, dispatch the `tester` seat naming the job worktree, the job branch, the slice's commit, each behaviour to
  break, and the exact focused test command and test count its handoff named. An ordinary bug fix or routine feature
  takes no tester run: its red-before-green, the same focused test failing for the claimed reason before the change and
  passing after it, and the fresh review are its proof.
- Create a private clone folder in the job's ignored .claude/worklog/. Make the private temporary folder on disk
  outside Git checkouts and the system temporary folder with `mkdir -p "$HOME/.cache"` then
  `mktemp -d "$HOME/.cache/fabraik-tester.XXXXXXXX"`; on Linux confirm with `findmnt -T "$HOME/.cache"` that it is
  not `tmpfs`, and where it is, or where that folder lies in a Git checkout, use another folder on disk outside
  both, as the helper tabs of the Herdr lead reference do. Record both absolute paths in the worklog before dispatch
  and give them to the tester. Write its report and receipts in the worklog. If cleanup is unconfirmed, settle
  the recorded temporary folder first, then the clone folder, under closeout's Disposable job cleanup.
- A behaviour the tester reports `green` goes back to a builder as a true review finding does, unless the session
  refutes it by running the break itself, before any review dispatch: a `strict-tdd` claim through the review-repair
  route of [strict-construction.md](strict-construction.md). The tester then runs once more on the repaired behaviours;
  a behaviour still `green` is settled as "6. Verify and review" settles a finding after two repair cycles whose true
  findings do not mostly land on additions the card does not name. A behaviour reported `untested` or `failing before
  any break`, or missing from the report, is settled by the session before review and never counts as `red`. A tester
  that cannot be dispatched, or returns no report, leaves every behaviour missing from the report. No tester run counts
  as a review round.
- A tester run is evidence beside the session's own and discharges no mutation the repository's testing strategy
  requires. A repair to a test or its oracle never weakens an assertion that protects a protected invariant.
