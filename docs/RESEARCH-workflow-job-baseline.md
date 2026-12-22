---
description: This record measures three merged Fabraik jobs under the workflow as it stood before any pilot change. It gives elapsed time by step, tokens, attempts, evidence problems and recurring friction.
---

# Job workflow baseline

This record measures three merged jobs, #1164, #1167 and #1173, run under the Fabraik workflow before any pilot change. You use it as the baseline that a later pilot is compared against. It answers the first acceptance criterion of [card #1190](https://github.com/zaingulel/fabraik/issues/1190) and states the recurring friction facts of the second. Its sections to this point report figures and choose no pilot; the pilot decision, the candidate dispositions and the comparison method follow them.

Each figure comes from the job's Claude Code session transcript, the Codex session logs, the pull request and its check runs. A measure that cannot be computed reads "unavailable" with its cause, never zero or blank.

## Jobs measured

Each job is one Herdr job session with a Claude Code coordinator. Each ran the code review tier with the two named Codex reviewers and no sign-off. Each merged on the day its session started. Each transcript runs 42 to 50 minutes.

| Fact | #1164 | #1167 | #1173 |
|---|---|---|---|
| Card title | Reviews stop looping and the Herdr coordinator manual has room again | The coordinating session makes small mechanical changes itself, and the resume skill is tidied | Adopter documentation lint passes on the shared-files skill's upstream repository reference |
| Pull request | #1169 | #1171 | #1175 |
| Session id | 0a2c1823-1ee0-4cfa-a4b3-b28e034737f5 | e59f80ae-302d-40ea-ad89-a460ad62375e | 2239f0cd-98a6-4d5d-85ec-8997d3e27113 |
| Base commit (first 12 characters) | fbb5c9587a10 | da6ced2ddcb2 | 81d390114bf8 |
| Merged head, which is also the reviewed commit | ec6ea8cfc933 | c38557585ee1 | 662ec23a8dae |
| Merge commit | da6ced2ddcb2 | 2b06be9e8884 | aad88d073696 |
| Size | +209 / -140, 19 files | +557 / -450, 42 files | +39 / -8, 6 files |
| Shape | Text-only instruction change | Instruction change with a changed test | `strict-tdd` code fix |
| Construction modes recorded | evidence-required (text only), preservation | changed test, documentation with no executable rule | `strict-tdd` |
| Review line | tier=code rounds=4 raised=2 fixed=2 dismissed=0 deferred=0 | tier=code rounds=3 raised=2 fixed=2 dismissed=0 deferred=0 | tier=code rounds=2 raised=1 fixed=1 dismissed=0 deferred=0 |
| Transcript length | 45m 35s | 49m 47s | 42m 03s |

The jobs are comparable in route and ordinary in content. They cover the three shapes Fabraik usually ships. The sizes differ widely, so compare phases within a job before you compare totals across jobs.

Comparability limits:

- #1164 and #1167 changed the review and mechanical-change rules themselves. Each job ran the workflow at its own base commit, which the table lists.
- All three jobs predate #1191 (`90d8789af`, "Run affected tests during builds and align the install matrix"). Their build and verification times are not a valid "before" for a verification pilot measured after #1191, unless the comparison says so.
- The Herdr coordinator that started each job is a shared session. Its own tokens are not in these figures.

Jobs left out, with the reason:

| Job | Reason |
|---|---|
| #1170 and #1174 | Release notes only |
| #1159 and #1117 | Two sessions each, and #1159 has 17 review attempts |
| #1157 and #1163 | Sign-off tier, with 70 and 9 files |
| #1176 | Windows check workflow, 7 subagents and a 21 MB transcript |

## How each measure was taken

The measurement ran as an uncommitted script that left with its worktree. This section is the method, so a later comparison can repeat it without the script.

### Phases

Each phase starts at the first occurrence of its marker in the main transcript file, read in file order. Each phase ends where the next starts. Times are wall clock in UTC.

| Phase | Resume step | Starts at |
|---|---|---|
| Queue and launch | 2 to 3 | The claim comment's creation time on the card, ending at the first transcript line |
| Setup | 3 | The first transcript line |
| Plan and plan review | 4 | The first subagent dispatch of any seat, the plan-file write or a Codex launch, whichever comes first |
| Build | 5 | The first edit or write to a tracked path, or the first shell call whose command or invoked worklog script writes a tracked path |
| Verification | 6 | The first run-log call after the last build completion before review |
| Review and repair | 6 | The first code-review launch |
| Deliver and merge watch | 7 to 8 | The first push or pull request creation, ending at the pull request's merge time |
| Closeout | closeout | The merge time, ending at the last transcript line |

Rules that settle the edge cases:

- A boundary whose first occurrence falls after a later phase's boundary counts as not found. Its two adjoining phases read "unavailable".
- If only the plan marker is missing, one merged phase runs from the first transcript line to the Build boundary. It is named "Setup and plan (inline)".
- A plan review launched after the Build boundary is listed under attempts. It is not a phase.
- A mutation-proof edit, meaning an edit and its restore of the same content, is verification and not build. The last build completion excludes it.
- Compaction-summary lines carry no usage and are ignored for timing.
- Tokens split by each assistant line's own timestamp against the boundary times.

### Tokens

- Coordinator tokens come from the assistant lines of the main transcript. A request that streams over several lines counts once, by its request id. The fields are input, cache write, cache read and output. Thinking sits inside output and is never added again.
- Claude subagent tokens come from each subagent transcript with the same counting. The seat comes from the subagent's metadata.
- Codex tokens come from the last token-count event of each session log. Codex input includes cached tokens, and Claude input excludes them, so the two are never added together.
- Codex launcher sessions and explorer sub-sessions are kept apart from the reviewer seats.
- A Codex launch run with the ephemeral flag keeps no session log. Its usage is taken only from an events log that the transcript quotes in full. Otherwise it reads "unavailable".

### Matching Codex sessions to a job

- A launch is a shell call that runs `codex exec` directly. It is also a call to a worklog script whose text, written earlier in the transcript, runs `codex exec`. Each `codex exec` line counts once per run, and a line in a shell function counts once per call of that function.
- A launch is a code review when its output file is named `review.md` or its seat argument is `primary` or `supplemental`. Plan-review and tester launches are not code reviews.
- The exact match reads the thread id that the transcript or its tool results hold. That id names the session log. A fallback, used for #1167 only, takes the Codex root sessions started inside the job's time window whose first message names the job.
- Sub-sessions attach through the parent thread id in their metadata. A guardian session counts only when its parent chain reaches a matched root.
- The count of matched roots must equal the count of non-ephemeral launches that ran. It does in all three jobs: 4 of 4, 2 of 2 and 2 of 2. A mismatch would be reported as incomplete, never filled.

### Attempts and evidence

- Attempts are Codex launches with their kind, ephemeral flag and validity. They also include repeated subagent dispatches, run-log executions, pushes and tool results that carry an error.
- A run-log execution is any call of `scripts/run-log.mjs`, in the main session or a subagent. The pull request body's receipts supply the exit, elapsed time, rerun reason and head.
- Missed evidence is a reviewer finding that names missing evidence or an item in the pull request's Untested list. A hook or guard refusal that names a missing receipt or check also counts.
- Stale evidence is a receipt whose head differs from both the reviewed commit and the merged head, red and mutation receipts excluded. The record lists it and does not judge the reuse rule.
- Invalid evidence is reviewer output that fails validation, a refused handoff, or a nonzero receipt relied on as a pass.
- An item the rules cannot classify is listed as unclassified.

## Elapsed time by step

The table gives each job's phase times and the median over the jobs where the phase is available. The median of two jobs is the mean of the two.

| Phase | #1164 | #1167 | #1173 | Median (jobs covered) |
|---|---|---|---|---|
| Queue and launch | unavailable | unavailable | unavailable | unavailable for all three |
| Setup | 5m 29s | 1m 43s | unavailable | 3m 36s (#1164, #1167) |
| Plan and plan review | 5m 43s | 13m 10s | unavailable | 9m 26s (#1164, #1167) |
| Setup and plan (inline) | not split | not split | 4m 16s | 4m 16s (#1173 only) |
| Setup and plan combined (sum of the two rows, or the inline row) | 11m 12s | 14m 53s | 4m 16s | 11m 12s (all three) |
| Build | 0m 20s | 4m 23s | 1m 08s | 1m 08s (all three) |
| Verification | 3m 29s | 3m 12s | 12m 21s | 3m 29s (all three) |
| Review and repair | 12m 10s | 10m 34s | 6m 54s | 10m 34s (all three) |
| Deliver and merge watch | 17m 13s | 15m 07s | 16m 04s | 16m 04s (all three) |
| Closeout | 1m 11s | 1m 38s | 1m 20s | 1m 20s (all three) |
| Transcript total | 45m 35s | 49m 47s | 42m 03s | 45m 35s (all three) |

The queue phase is unavailable because each claim comment is created after its job's first transcript line. The pairs are 03:37:33Z against 03:36:22Z, 04:23:38Z against 04:22:24Z and 09:59:10Z against 09:57:43Z. The phase would start before the session exists.

#1173 made its plan inline. The plan-review launch that its data shows falls after the Build boundary, so the plan boundary counts as not found. The record shows the combined phase and never splits it.

### Phase boundaries by job

| Phase | #1164 | #1167 | #1173 |
|---|---|---|---|
| Setup | line 7 | line 7 | line 7 |
| Plan and plan review | line 414, plan-file write | line 220, explorer dispatch | not found |
| Build | line 653, script writing tracked files | line 714, script writing a tracked file | line 442, edit to a tracked test file |
| Verification | line 708, first run-log call | line 1157, first run-log call | line 577, first run-log call |
| Review and repair | line 806, review launch script | line 1345, review launch script | line 883, review launch script |
| Deliver and merge watch | line 1173, push | line 1795, push | line 1316, push |
| Closeout | line 1306, merge time quoted | line 1880, merge time quoted | line 1401, merge time quoted |

The merge times are 04:20:46Z, 05:10:34Z and 10:38:26Z.

### Required and installed-copy checks on the merged head

The required check is `test`. The other rows run on the merged head and are not required. Each job also lists six skipped entries, which never ran and carry no time.

| Check | #1164 | #1167 | #1173 |
|---|---|---|---|
| `test` (required) | 0m 05s | 0m 04s | 0m 05s |
| Installed copy, Linux runner | 9m 58s | 8m 47s | 7m 11s |
| Installed copy, macOS runner | 7m 09s | 10m 03s | 7m 05s |
| Installed copy, Windows runner | 11m 24s | 13m 38s | 14m 49s |
| `quality` | 4m 03s | 4m 22s | 3m 46s |
| `reach` | 0m 09s | 0m 09s | 0m 09s |

The required `test` check starts 1 second, 16 seconds and 1 second after the last installed-copy check completes, in the three jobs in order.

## Tokens

### Coordinator

All 371 requests of the three coordinators ran on the model claude-fable-5-2. The data names no request without usage and no assistant line without a request id.

| Job | Requests | Input | Cache write | Cache read | Output |
|---|---|---|---|---|---|
| #1164 | 113 | 244 | 467,657 | 18,660,499 | 76,088 |
| #1167 | 135 | 280 | 542,285 | 21,308,606 | 111,234 |
| #1173 | 123 | 268 | 519,833 | 19,864,472 | 61,495 |

By phase:

| Job | Phase | Requests | Input | Cache write | Cache read | Output |
|---|---|---|---|---|---|---|
| #1164 | Setup | 27 | 58 | 184,781 | 3,813,028 | 31,109 |
| #1164 | Plan and plan review | 13 | 28 | 115,895 | 1,901,549 | 14,628 |
| #1164 | Build | 4 | 8 | 13,345 | 585,347 | 1,236 |
| #1164 | Verification | 10 | 22 | 14,311 | 1,588,757 | 4,394 |
| #1164 | Review and repair | 32 | 72 | 42,409 | 6,065,819 | 18,409 |
| #1164 | Deliver and merge watch | 14 | 30 | 13,458 | 2,997,525 | 2,467 |
| #1164 | Closeout | 13 | 26 | 83,458 | 1,708,474 | 3,845 |
| #1167 | Setup | 15 | 32 | 71,532 | 1,290,394 | 7,672 |
| #1167 | Plan and plan review | 25 | 52 | 220,330 | 3,889,883 | 47,357 |
| #1167 | Build | 31 | 64 | 62,094 | 5,092,087 | 25,608 |
| #1167 | Verification | 15 | 30 | 20,792 | 3,083,191 | 7,513 |
| #1167 | Review and repair | 29 | 60 | 147,363 | 4,252,603 | 18,010 |
| #1167 | Deliver and merge watch | 9 | 18 | 2,698 | 1,603,010 | 1,397 |
| #1167 | Closeout | 11 | 24 | 17,476 | 2,097,438 | 3,677 |
| #1173 | Setup and plan (inline) | 25 | 54 | 284,722 | 3,103,702 | 20,493 |
| #1173 | Build | 11 | 22 | 17,301 | 1,539,840 | 4,997 |
| #1173 | Verification | 31 | 70 | 57,337 | 5,705,245 | 12,732 |
| #1173 | Review and repair | 35 | 76 | 134,818 | 6,136,962 | 17,991 |
| #1173 | Deliver and merge watch | 8 | 18 | 2,660 | 1,211,684 | 1,243 |
| #1173 | Closeout | 13 | 28 | 22,995 | 2,167,039 | 4,039 |

### Workers

Claude and Codex input fields are never added together. Codex input includes cached tokens, and Claude input excludes them. Codex also reports reasoning output as its own field, and the record does not add it to output.

Claude subagents: only #1167 dispatched one, an explorer in the plan phase.

| Job | Seat | Sessions | Requests | Input | Cache write | Cache read | Output |
|---|---|---|---|---|---|---|---|
| #1167 | Explorer | 1 | 16 | 32 | 86,922 | 882,982 | 19,785 |

Codex sessions by seat. A launcher is the session that the launch script starts, and an explorer is a sub-session that a reviewer starts. Both are kept apart from the reviewer seats.

| Job | Seat | Sessions | Input | Cached input | Output | Reasoning output |
|---|---|---|---|---|---|---|
| #1164 | Plan review launch (ephemeral, from a quoted events log) | 1 | 1,255,616 | 1,124,608 | 9,968 | 4,003 |
| #1164 | Launcher, code review | 4 | 691,641 | 582,400 | 4,521 | 13 |
| #1164 | Reviewer | 3 | 3,537,491 | 3,235,712 | 17,495 | 4,339 |
| #1164 | Reviewer-supplemental | 1 | 529,792 | 481,920 | 1,964 | 245 |
| #1164 | Explorer, code review | 4 | 1,503,016 | 1,162,112 | 7,439 | 869 |
| #1167 | Plan review launch (ephemeral, from a quoted events log) | 1 | 1,893,601 | 1,750,784 | 11,202 | 5,271 |
| #1167 | Tester launch (ephemeral) | 1 | unavailable | unavailable | unavailable | unavailable |
| #1167 | Launcher, code review | 2 | 456,059 | 401,792 | 2,853 | 110 |
| #1167 | Reviewer | 1 | 1,381,654 | 1,252,352 | 9,639 | 3,680 |
| #1167 | Reviewer-supplemental | 1 | 575,588 | 506,880 | 1,587 | 213 |
| #1167 | Explorer, code review | 2 | 720,150 | 576,768 | 2,731 | 182 |
| #1173 | Launcher, code review | 2 | 376,087 | 322,432 | 2,518 | 208 |
| #1173 | Reviewer | 1 | 1,132,433 | 1,041,536 | 6,019 | 2,105 |
| #1173 | Reviewer-supplemental | 1 | 482,029 | 427,520 | 1,917 | 241 |
| #1173 | Explorer, code review | 2 | 401,666 | 252,672 | 1,590 | 170 |

The two plan review rows take their usage from an events log that the transcript quotes. It sits at line 1074 for #1164 and line 1727 for #1167. #1173 launched no plan review.

The reviewer output of the first code-review pair matches the figures on the card:

| Job | Reviewer | Reviewer-supplemental | Pair total | Card figure |
|---|---|---|---|---|
| #1164 | 7,650 | 1,964 | 9,614 | 9,614 |
| #1167 | 9,639 | 1,587 | 11,226 | 11,226 |
| #1173 | 6,019 | 1,917 | 7,936 | 7,936 |

Codex sessions matched to #1164 and #1173 by exact thread id, and to #1167 by the fallback window match.

## Attempts and retries

### Review rounds and Codex launches

The review line gives the rounds each job recorded. The launch tables count Codex launches by the script, so the two counts need not agree. The record does not reconcile them.

| Job | Rounds | Raised | Fixed | Dismissed | Deferred | Codex launches |
|---|---|---|---|---|---|---|
| #1164 | 4 | 2 | 2 | 0 | 0 | 5 |
| #1167 | 3 | 2 | 2 | 0 | 0 | 4 |
| #1173 | 2 | 1 | 1 | 0 | 0 | 2 |

Every launch ended with script exit 0.

| Job | Launch | Kind | Seat or round | Ephemeral | Valid | Phase |
|---|---|---|---|---|---|---|
| #1164 | 1 | Plan review | single | yes | yes | Plan and plan review |
| #1164 | 2 | Code review | primary | no | yes | Review and repair |
| #1164 | 3 | Code review | supplemental | no | yes | Review and repair |
| #1164 | 4 | Code review | round 2, repair | no | yes | Review and repair |
| #1164 | 5 | Code review | round 3, rebase | no | yes | Review and repair |
| #1167 | 1 | Plan review | single | yes | yes | Plan and plan review |
| #1167 | 2 | Tester | single | yes | no, no completion line | Verification |
| #1167 | 3 | Code review | primary | no | yes | Review and repair |
| #1167 | 4 | Code review | supplemental | no | yes | Review and repair |
| #1173 | 1 | Code review | primary | no | yes | Review and repair |
| #1173 | 2 | Code review | supplemental | no | yes | Review and repair |

Repeated subagent dispatches: none in any job. #1167 dispatched one Claude explorer, in the plan phase, and the other two jobs dispatched none.

Pushes: each job ran one push, which exited 0.

### Run-log executions

| Job | Executed | Refused | Nonzero exit | Flagged reruns | Reruns with a stated reason |
|---|---|---|---|---|---|
| #1164 | 8 | 2 | 0 | 5 | 0 |
| #1167 | 18 | 2 | 3 | 9 | 9 |
| #1173 | 11 | 2 | 5 | 4 | 4 |

The nonzero receipts:

- #1164: none.
- #1167: one documentation lint failure that was fixed and rerun, and two mutation reds that the receipts label as mutations.
- #1173: one red before the link fix, which the receipt labels as such, and four runs of the script suite at convergence. The evidence section lists those four.

In #1164 the five flagged reruns state no reason. Each ran at a different head from the previous run of the same label.

### Tool errors

| Job | Kind | Count | By phase |
|---|---|---|---|
| #1164 | Hook refusal | 1 | Setup 1 |
| #1164 | Command failure | 2 | Setup 2 |
| #1164 | Worktree guard refusal | 2 | Verification 2 |
| #1167 | Hook refusal | 1 | Setup 1 |
| #1167 | Command failure | 5 | Setup 1, Plan 1, Build 2, Review and repair 1 |
| #1167 | Worktree guard refusal | 2 | Build 2 |
| #1173 | Hook refusal | 1 | Setup and plan (inline) 1 |
| #1173 | Command failure | 6 | Setup and plan (inline) 1, Build 1, Verification 4 |
| #1173 | Worktree guard refusal | 2 | Build 2 |

Totals are 5, 8 and 9 errors. The hook refusal in each job is a Bash pre-tool hook error. Each worktree guard refusal is a command that names git, which the guard refuses in a worktree session. Three of #1173's four verification failures report a used-up disk quota, and the fourth prints a disk usage listing.

## Missed, stale or invalid evidence

No job has a hook or guard refusal that names a missing receipt or check. No job has a blocking stop hook, a refused handoff or an Untested item in its pull request body.

### Missed

Reviewer findings that name evidence:

| Job | Seat and round | File | Gist |
|---|---|---|---|
| #1164 | Reviewer, round 1 | `docs/CODING-STANDARDS.md` | Narrow a scope rule to added compatibility or recovery. The finding is in the constraint lens and asks for a wording edit on the evidence route already in use. |
| #1167 | Reviewer, round 1 | `scripts/lib/repo-invariants.test.mjs` | Keep the release-update test on the link destination and read the link with the Markdown parser. Drop the prose match. |
| #1167 | Reviewer-supplemental, round 1 | `scripts/lib/repo-invariants.test.mjs` | The changed test pins a prose word, against the testing strategy's rule that instruction tests pin mechanical facts. |
| #1173 | Reviewer-supplemental, round 1 | `src/.agents/skills/shared-files/SKILL.md` | The worklog records no focused installed evidence for a manifest-listed shared-file change. The finding asks for a focused installed sample. |

For #1173, a run-log receipt for a focused installed sample, exit 0, appears in the Review and repair phase.

### Stale

#1173 has one stale receipt: "adopter fixture green after the link fix", exit 0, run at head c80d8867128d. The reviewed commit and the merged head are 662ec23a8dae. The record does not judge whether the receipt could be reused. #1164 and #1167 have none.

### Invalid

#1167's tester launch, a Codex launch with the ephemeral flag, wrote output with no completion line. The output was not empty and the script exited 0. The launch is invalid and its tokens are unavailable. #1164 and #1173 have no invalid reviewer output.

### Unclassified

#1173 quotes five runs of "script suite at convergence" at head 662ec23a8dae. Four exited nonzero. They are not labelled red or mutation, and the record does not judge whether any was relied on as a pass. The reasons are the rerunReason fields of the receipts, quoted.

| Run | Exit | Elapsed | Stated reason |
|---|---|---|---|
| 1 | 1 | 2m 02s | none stated |
| 2 | 1 | 3m 02s | "first run failed while /tmp was at its file-count limit (df -i 91 percent before the run); temporary files moved to the home volume" |
| 3 | 1 | 3m 01s | "first run failed while /tmp was at its file-count limit (df -i 91 percent before the run); temporary files moved to a short folder on the home volume, since a longer one overran the socket path limit in one test" |
| 4 | 1 | 3m 04s | "runs with temporary files on the home volume passed all but one test that needs the tmpfs volume; rerun on /tmp with 105142 files free there" |
| 5 | 0 | 2m 35s | "earlier runs failed with Disk quota exceeded on /tmp; the owner approved clearing the Node compile cache there, which freed 144000 files" |

Runs 1 to 4 are the unclassified items. Run 5 passed after the owner approved clearing the Node compile cache.

## Unavailable measurements

| Measure | Cause | What would make it available |
|---|---|---|
| Elapsed time of Queue and launch, all three jobs | The claim comment is created after the first transcript line, so the marker falls inside Setup | A launch time recorded before the session starts, such as the Herdr coordinator's own start record for the card |
| Elapsed time of Setup and of Plan and plan review, #1173 | The plan was made inline and no marker precedes the Build boundary | A plan-file write or plan dispatch before the first edit |
| Herdr coordinator tokens for claim and launch | The coordinator session is shared across jobs, so its tokens are not attributable to one card | A per-card token record from the coordinator |
| Session logs of ephemeral Codex launches: plan review in #1164 and #1167, tester in #1167 | The ephemeral flag makes Codex keep no session file | Running the launch without the flag, or quoting its events log in the transcript |
| Tokens of the #1167 tester launch | Ephemeral, and the transcript quotes no events log for it | The same |
| Herdr event history for the jobs | No Herdr event history was persisted for these jobs | A stored event history per job, which would also give queue time |

## Recurring friction

Each item states how many of the three jobs show it. The items are facts and carry no recommendation.

| Friction | Jobs showing it | Figures |
|---|---|---|
| Deliver and merge watch is the longest phase | 3 of 3 | 17m 13s, 15m 07s and 16m 04s. The required `test` check takes 5, 4 and 5 seconds. The slowest installed-copy check, on the Windows runner, takes 11m 24s, 13m 38s and 14m 49s. |
| The job writes its own launch scripts for Codex reviews | 3 of 3 | 4 scripts in #1164 (plan review, review, repair review, rebase review), 3 in #1167 (plan review, tester, review) and 1 in #1173 (review). |
| The full script suite runs more than once | 3 of 3 | 3 runs in 8m 59s, 2 runs in 5m 00s and 5 runs in 13m 45s. |
| A worktree guard refusal of a command that names git | 3 of 3 | 2 each, in Verification for #1164 and in Build for #1167 and #1173. |
| A Bash pre-tool hook error in setup | 3 of 3 | 1 each. |
| A reviewer finding in the evidence lens | 2 of 3 | 2 findings in #1167 and 1 in #1173. #1164's one finding that names evidence sits in the constraint lens. |
| Disk space exhausted during verification | 1 of 3 | #1173: three quota errors and one disk listing among its 4 verification command failures. |
| An invalid reviewer or tester output | 1 of 3 | #1167: the tester launch has no completion line. |
| A stale receipt | 1 of 3 | #1173: one receipt at a head earlier than the reviewed commit. |

Why each script suite repeats:

- #1164: the three runs sit at three different heads, one in Verification and two in Review and repair. The receipts state no reason.
- #1167: the first run is in Verification at head fbbcc6b5bc96. The second follows a committed review repair, which its receipt states as the reason.
- #1173: all five runs are at one head. The stated reasons are the file-count limit on `/tmp`, a test that needs the tmpfs volume and a used-up disk quota. The fifth passed after the owner approved clearing a cache.

## Pilot decision

The pilot used `scripts/review-pair.mjs` as a Fabraik-local command outside the manifest. It froze one review
pair, launched both Codex reviewers, waited for both and validated each relay. Changing the files adopters receive
required a separate owner decision.

### Verification evidence does not qualify

The repeated suite runs are the larger measured repeat cost. The reruns after the first run take about 6, 3 and 12 minutes in #1164, #1167 and #1173. Reporting which results apply would remove none of them:

- #1164's three runs and #1167's two were each on a new head after a repair or rebase. The [testing strategy](TESTING-STRATEGY.md) reruns the suite for "any new head".
- #1173's four extra runs failed on a full `/tmp`, an invalidated environment, as the unclassified table above shows.
- Missed evidence recurred in 1 of 3 jobs: #1173's focused installed sample.
- All three jobs predate #1191, so no valid "before" exists for a verification pilot.

The only lever on that cost is fewer checks, a change to the testing strategy outside the eight candidates.

### The review runner qualifies under the friction route

The [machinery rule](../src/.agents/skills/resume/references/machinery.md) admits machinery for friction measured in the baseline, after a simpler approach was tried. The review runner meets both.

- The same friction in 3 of 3 jobs. Each coordinator re-derived the launcher procedure into its own scripts. Each shaped them differently. #1164 wrote one 63-line script that launches both seats in parallel, plus 49-line repair and rebase variants. Job #1167 wrote a 39-line prepare script and a 14-line per-seat runner. Job #1173 wrote a 17-line helper that takes model and effort by hand. Only job #1167 applies the Astra launcher rule. Only job #1164 keeps stderr. None validates the relay or the `Named Codex seat completed` receipt in code. Review and repair cost 18,409, 18,010 and 17,991 coordinator output tokens.
- A simpler approach was tried first. The sentence route ran in all thirteen jobs the baseline considered. It was the cross-review manual and the launcher block of the Codex reference. Every measured job still wrote a script, because the repository's instructions put multi-step shell work in a scratch script. No native feature launches a named Codex seat from Claude Code with frozen inputs. Dropping the supplemental seat or the settled list would change review semantics, which card #1190 keeps intact.
- The saving is small. Launch to validation takes 3m 59s, 4m 16s and 3m 21s, which is reviewer time a runner cannot shorten. The saving is preparation, which is coordinator output from preparation minus coordinator output from launch: 1,818, 2,748 and 12,732 tokens. It is also reliability: no per-job transcription, and validation in code. Reviewer tokens are unchanged.

The recurring cost is one module, one entry file and one test file, which run in well under a second in `npm run test:scripts`. The pilot retained a separate native verification step and a manual launcher procedure.

## Candidate dispositions

Each of the eight candidates of card #1190 gets one disposition. Only the review runner is piloted. The others hold until the evidence in the last column exists, since the baseline does not show their friction.

| # | Candidate | Disposition | Measured basis | Quality, speed and tokens | Judgment retained | Evidence before a build |
|---|---|---|---|---|---|---|
| 1 | Review runner | Standard route | Hand-written launchers in 3 of 3 jobs | Steadier evidence; faster in preparation only; reviewer tokens unchanged | Reviewer analysis and settling findings | Observe the first three regular rounds |
| 2 | Verification results | Hold | Reruns are rule-required or environmental; missed evidence in 1 of 3 jobs | Little saving after #1191 | Which checks are required | Three jobs after #1191, 2 of 3 with an avoidable rerun or a stale claim at review |
| 3 | Builder handoff driver | Hold | No builder dispatches; 0 refused handoffs | Unmeasured | Scope, files, proof | Three multi-slice jobs with transcription errors, compared with plans that fill the handoff fields directly |
| 4 | Job startup | Hold, to #1188 | Setup of 1m 43s to 5m 29s; a `block-unsafe-git` refusal in setup in 3 of 3 jobs | Setup is short | Work pick, scope | #1188's outcome, then setup friction in 3 jobs |
| 5 | Test-first evidence | Hold, to #963 | One `strict-tdd` job; 0 refused handoffs | Unmeasured | Whether a red failed for the right reason | #963 merged, then refused handoffs in 3 jobs |
| 6 | Tier pre-check | Hold | 0 missed reviews; all three jobs ran the code tier | Unmeasured | Mixed changes, reach | A missed mandatory review twice despite the sentence |
| 7 | Approval settings | Hold | 0 stale-setting errors | Unmeasured | Owner approvals | A settings misread twice |
| 8 | Test-revert helper | Hold | Mutations in 1 of 3 jobs, all receipts valid | Unmeasured | Which mutation proves the claim | Invalid or unexecuted mutation receipts in 3 jobs |

Two facts sit outside the eight and are recorded only. Deliver and merge watch is the longest phase, at 15m 07s to 17m 13s. The installed matrix sets it, and the card puts the matrix outside this pilot. Each job also had two worktree guard refusals, which fall in #1188's area.

## Comparison method

The pilot's full review pair ran through `review-pair`. Its measures use the methods above.

| Measure | How it is taken |
|---|---|
| Preparation to validation | From the first runner call to the coordinator's acceptance after native verification |
| Launch to validation | From the launch time the runner prints |
| Coordinator output from preparation and from launch | This session's transcript, counted once per request id |
| Reviewers' output | Codex session logs found by the printed `thread_id`, reviewer and reviewer-supplemental seats only |
| Attempts and invalid results | The runner's per-seat result lines |
| Coordinator-authored launch-script lines | Counted against 63, 53 and 17 in the three baseline jobs |

The comparison is against the three jobs and the card's ten-job medians. Those are 7m 15s and 12,560 tokens, 5m 23s and 6,357 tokens, and 11,908 tokens.

The verdict rule is fixed before the measurement:

| Verdict | When |
|---|---|
| Keep on trial | The pair validates on its first attempt with no runner-caused failure, and coordinator output from preparation is at or below 12,560 |
| Revise | Any attempt fails for a runner cause |
| Drop | A relay needed manual repair, or a prompt departed from the route's inputs |

This job's review pair ran through the runner and gave these figures. A baseline cell reads "not recorded" where the earlier sections hold no per-job value.

| Measure | This job | #1164 | #1167 | #1173 | Card median |
|---|---|---|---|---|---|
| Preparation to validation | 301 s (5m 01s) | not recorded | not recorded | not recorded | 7m 15s |
| Launch to validation | 298 s (4m 58s) | 3m 59s | 4m 16s | 3m 21s | 5m 23s |
| Coordinator output from preparation | 3,840 tokens | not recorded | not recorded | not recorded | 12,560 |
| Coordinator output from launch | 3,653 tokens | not recorded | not recorded | not recorded | 6,357 |
| Preparation cost (from preparation minus from launch) | 187 tokens | 1,818 | 2,748 | 12,732 | not stated |
| Reviewers' output | 10,706 tokens (reviewer 8,882, reviewer-supplemental 1,824) | 9,614 | 11,226 | 7,936 | 11,908 |
| Attempts per seat | 1 | 1 | 1 | 1 | not stated |
| Invalid results | 0 | 0 | 0 | 0 | not stated |
| Coordinator-authored launch-script lines | 0 | 63 | 53 | 17 | not stated |

The coordinator's model for this job was `claude-opus-5-5`.

Verdict: keep on trial. The pair validated on its first attempt with no runner-caused failure, and coordinator output from preparation, 3,840 tokens, is below 12,560.

Three facts bound that verdict:

- The coordinator still wrote a 47-line script for native-child verification. That step was outside the pilot runner, and its cost is not in the launch-script count.
- A fresh review of the runner found five defects in its own checks. These were a quoted or truncated receipt counted as valid and a verdict accepted without its findings or dismissed arrays. They were also a crash when codex could not start, an unfrozen plan and a racy attempt folder. They were fixed with tests before merge. The measured pair ran on the runner before those fixes, and native verification confirmed both relays genuine.
- The subsequent rollout decision makes the runner the shared standard without a three-job gate.

Four things stay unmeasured until later jobs:

- The sample is one job.
- This coordinator's model differs from the baseline's `claude-fable-5-2`, which confounds tokens.
- Repair rounds across jobs.
- The reverse route, a Codex coordinator with Claude seats, was outside the pilot.

The comparison stays on the initial review pair. A repair is checked by the scoped repair pass the review procedure names. That is the same reviewer with its context intact, or the coordinating session. It is never checked by a fresh `review-pair --seats primary` run, so it gives no second sample.

## Standard route observation

The owner approved the runner as the standard paired review route. The pilot remains one measured job, with
the limits recorded in the comparison. The shared command includes both writer directions and native-child
verification. Record the first three regular paired rounds here as observations. A failure is repaired or sent to
the owner under the review rules; these observations do not gate a merge.

| Round | Reviewed head | Writer and seat routes | Attempt outcomes | Fallback reason | Timing or usage |
|---|---|---|---|---|---|
| 1, [rollout card #1194](https://github.com/zaingulel/fabraik/issues/1194) | `b5dc80c338fdd6a483bbcfaddf7acb38e947c568` | Codex writer, Claude Code primary, Antigravity `gemini-4-neon-high` supplemental | Both valid | None | Claude Code 395.207 s, Antigravity 830.650 s |
| 2 | pending | pending | pending | pending | pending |
| 3 | pending | pending | pending | pending | pending |
