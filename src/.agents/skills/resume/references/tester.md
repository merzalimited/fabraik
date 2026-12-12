# Tester

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## 5. Build: the tester

- For a slice the **Tester** bullet under "5. Build" names, dispatch the `tester` seat naming the job worktree,
  the job branch, the slice's commit, each behaviour to break, and the exact focused test command and test count its
  handoff named. Any other bug fix or feature takes no tester run: its red-before-green, the same focused test failing
  for the claimed reason before the change and passing after it, and the fresh review are its proof.
- Create a private clone folder in the job's ignored .claude/worklog/. Make the private temporary folder on disk
  outside Git checkouts and the system temporary folder with `mkdir -p "$HOME/.cache"` then
  `mktemp -d "$HOME/.cache/fabraik-tester.XXXXXXXX"`; on Linux confirm with `findmnt -T "$HOME/.cache"` that it is
  not `tmpfs`, and where it is, or where that folder lies in a Git checkout, use another folder on disk outside
  both, as the helper tabs of the Herdr lead reference do. Record both absolute paths in the worklog before dispatch
  and give them to the tester. Write its report and receipts in the worklog. If cleanup is unconfirmed, settle
  the recorded temporary folder first, then the clone folder, under closeout's Disposable job cleanup.
- A behaviour the tester reports `green` is judged against the **Finding bar** in [review-and-push.md](review-and-push.md);
  one that meets it goes back to a builder as a true review finding does, unless the session refutes it by running the
  break itself, before any review dispatch: a `strict-tdd` claim through the review-repair route of
  [strict-construction.md](strict-construction.md). The tester's run on the repaired behaviours is a pass under the
  **Repair stop** in [review-routes.md](review-routes.md#repair-stop), and a behaviour still `green` is settled as that rule says. A
  behaviour reported `untested` or `failing before any break`, or missing from the report, is settled by the session
  before review and never counts as `red`. A tester that cannot be dispatched, or returns no report, leaves every
  behaviour missing from the report. A tester run is no review round.
- A tester run is evidence beside the session's own and discharges no mutation the repository's testing strategy
  requires. A repair to a test or its oracle never weakens an assertion that protects a protected invariant.
