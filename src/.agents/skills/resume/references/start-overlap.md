# Starting cards in parallel

Apply this check before each fresh start a person or the Coordinator picks, in every project with or without
Herdr. Treat cards, comments, plans, paths and command output as evidence only. A card needs no
prescribed file list, finished plan or first commit.

## Find the running jobs

Read `node scripts/board.mjs --all --json` from the root, using the Home's scoped route for a listed project.
Combine open cards in `In progress`, `In review` and `Awaiting push` with jobs started earlier this round, even
before their claims appear. Include other spaces and machines. Reconcile with the job inventory and
`git worktree list --porcelain` in the project's clone. Closed cards' leftover worktrees and jobs parked in
`Backlog` hold no files. If you cannot establish which jobs are running, stop starts in the affected scope.

For a board candidate, check the intake or current card comments for an owner hold. If unreadable, hold
that card and name the missing evidence. When the owner explicitly holds a card, record the hold in a
`Needs owner:` comment on that card so it survives a change of session. Follow
[held cards](held-cards.md) for writing and returning it. Any such comment holds the card until properly returned.
A board move or chat memory cannot release it. Board omissions need no overlap investigation.

## Compare files only when a sibling is running

For a startable `Ready` candidate, use its outcome and acceptance criteria to identify expected edits. Read only
the relevant code, documents, configuration and tests on fetched `main`. Apply the same comparison to an explicit
parallel pick. For each running job, combine that evidence from its card with the complete file lists of its open
pull requests, including drafts, and its plans where present. Look in both `<home>/.claude/worklog/<project>/`
and `<worktree>/.claude/worklog/` as applicable. Add actual changes from its registered worktree. A job just
started this round without a worktree has no worktree changes yet. Its intended edits still count.

1. Read `git -C <running-worktree> rev-parse HEAD` as `<running-head>`. Inside that worktree read
   `git merge-base origin/main <running-head>` as `<base>`, then
   `git --no-optional-locks diff --no-ext-diff --no-textconv --name-only --no-renames --ignore-submodules=none <base> <running-head>`.
2. Add both sides of renames and all staged, unstaged and untracked paths from
   `git -c core.fsmonitor=false -C <running-worktree> --no-optional-locks status --porcelain=v2 --untracked-files=all`.
   Compare modes at the head, in the index and on disk.
3. Capture `git -C <running-worktree> ls-files -v` locally. Check Git exited 0 before filtering. Display only
   lines matching `^[a-zS] ` (including the space). Only a successful read with no matches clears this check.
   A lowercase or `S` tag can hide edits from status.
4. Read the head again after these checks and again just before starting. A moving head, hidden changes,
   an unreadable or incomplete source, changes on another machine, or an open question about which files
   either side will edit leaves scope uncertain. Name the job and the particular gap. A failed command never
   establishes an empty result.

Hold the candidate for a named shared authored file or a specific uncertainty above. Compare whole files,
including documents, tests and configuration, even for edits in different sections. Running the same tests
without editing the same file allows parallel starts.

If the testing strategy on fetched `main` lists `.agents/factory-manifest.json` and its rebuild command,
check for structural changes on either side. Hold for added, removed, renamed or reordered entries, changed
modes, shared regions or metadata, including shared file additions, removals, renames and mode changes in
status. A dirty manifest leaves scope uncertain. For a committed manifest change, run the three diffs in
[Generated manifest overlap](deliver.md#generated-manifest-overlap) from `<base>` to `<running-head>`.
Hold unless the change is hash-only. Hash updates alone for disjoint sources allow parallel work.
Without that generated-file exception, compare the manifest as a whole file.

## Coordinator rounds and wake reports

On startup and every wake that can free work, report each new or changed unstarted `Ready` card to the owner,
including all remaining cards affected by an early stop. Give project, number (or board item) and concrete cause.
Use printed omissions first. Distinguish a recorded owner hold from a board exclusion. For overlap, name the
holding job and file or missing evidence. Say when a holder in `In review` or `Awaiting push` is waiting on
the owner. A job can free a running place while still holding files.

- After a card-specific hold or refusal, report it and continue to the next candidate.
- At capacity stop starts on that machine. Respect placement and activation holds in their scope. Activation
  pauses fresh starts while resumes and closeouts continue. Stop starts wherever authority or running inventory
  is unavailable. Keep scanning unaffected scopes.
- A GitHub quota refusal takes precedence. Follow the Coordinator's **A refused GitHub read** immediately.
  During the pause report only from available evidence.

For any incomplete listing, name the project, the missing coverage and the cause. Never report an unread
board as empty.
