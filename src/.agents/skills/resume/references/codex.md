# Codex

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## 3. Start the job

- For an authorized native run, follow [the native app route](runs.md#native-codex-app-run). When using a
  Codex-managed worktree per chat, use the existing managed checkout. For standard local jobs, use the physical
  worktree path returned by the startup command in "3. Start the job".
- For the manual setup in "3. Start the job", run
  `git worktree add ../jobs/<issue> -b job/<issue> <recorded-origin-main>`.
- Outside the native run route, prefix each shell command in the job worktree with
  `cd "<absolute-job-worktree>" && <command>` so the guard sees the directory and the command runs only if the
  directory change succeeds. For the first HEAD check, set the shell tool's `workdir` to the registered physical
  worktree path and issue `cd "<absolute-job-worktree>" && git rev-parse HEAD` as a separate tool call. If the guard
  refuses it because the witness was not recorded, run it again; after a second refusal, report the cause and continue.

## 4. Plan

Use this route to dispatch `architect`, `oracle` or `security-reviewer` on Codex. Supply scope, a completed
map or bounded lookup, the role's deliverable and an authoritative frozen card and comments snapshot. An
authorized coordinator outside the read-only boundary captures the snapshot once using the [tracker rules for
frozen reviews](../../cross-review/SKILL.md#freeze-the-inputs). Give the specialist the
snapshot in place of live tracker reads. For an owner-requested opinion asked outside a card, the question stands
in place of the snapshot.

Dispatch the installed named seat directly only when the parent's effective permissions are verified read-only,
the matching active hooks are trusted, the current depth has verified native capacity for the named seat and its
Explorer, and both the frozen snapshot and an authorized writer outside the read-only boundary are available.
Otherwise use the [named read-only seat launcher](#named-read-only-seat-launcher) from the authorized outer
coordinator with those inputs. If that coordinator cannot supply the snapshot or receive the result, report the
unavailable route and defer dispatch.

Omit OUTPUT FILE for the specialist and its `explorer` on either route. For an architect's plan, use
`Deliverable: full plan in final reply`. For an architect's preview, use the deliverable in
[mockup planning](visual.md#plan-from-a-mockup). Give the named launcher the requested mode's reply content and
finish line from that contract. The specialist verifies its Explorer's privately returned cited map before judging.
Use the same fresh-context requirements on the direct route. Verify the requested role, the model and effort the
[launcher rule](#named-read-only-seat-launcher) gives the child, terminal completion and exact final message before
accepting a deliverable or an unplanned return. The authorized
writer saves verified previews beside the worklog and complete plans and other results at their usual paths. For a
valid unplanned reply, record its reason with no deliverable. The `resume` skill under "4. Plan" handles caps and
unplanned returns.

## Named read-only seat launcher

The normal paired code review uses [the review runner](../../cross-review/SKILL.md#run-the-pair), whose
[Codex review routes](#codex-review-routes) say when a `reviewer` or `reviewer-supplemental` seat reaches this
launcher. It also serves specialist, single-seat, focused and manual fallback routes.

Run from the job worktree using the [shell command form in Start the job](#3-start-the-job). A Home job runs it from
the Home root instead, as the Codex seat row in [Job under a home](home-job.md) says. An owner-requested opinion asked
outside a card runs from the checkout the session is in. Verify the installed matching hooks are active and trusted
before dispatch.
Read `<seat>`'s model and effort from `.codex/agents/<seat>.toml` for the native child. Use the same values for the
launcher unless the seat's model is Astra. For an Astra seat, use the installed primary reviewer's model and effort for
the launcher, so the relay turn does not spend the costliest model by default; where the owner's settings put Astra on
that reviewer too, use them as set. If those settings are unavailable, report the launcher unavailable. Where an owner
instruction names another model for the seat, as the `shared-files` skill says under "Model defaults", the native
child starts on that model and the verification below requires it in place of the configured one.
Before preparing any files, [reserve and verify a private physical attempt](#private-attempt-reservation).
For a manual paired review, freeze the exact text for the native child's assignment separately from the launcher prompt.
Prepare the launcher prompt, result and events paths there before starting.

```sh
env -u HC_SESSION -u HC_TERMINAL_ID -u HC_TERMINAL_SOCKET -u HC_SCOPE -u PRE_APPROVED_RUN_SESSION -u PRE_APPROVED_RUN_CARD \
  -u PRE_APPROVED_RUN_REPO -u FABRAIK_COORDINATED_JOB -u FABRAIK_COORDINATED_COORDINATOR -u FABRAIK_WORKFLOW_ROOT \
  -u CODEX_THREAD_ID FABRAIK_SEAT_ROLE=<seat> \
  codex --ask-for-approval never -c 'approval_policy="never"' --disable apps --disable plugins --disable memories -c 'web_search="disabled"' exec -m <launcher-model> -c model_reasoning_effort=<launcher-effort> \
  -c agents.max_depth=2 -s read-only --skip-git-repo-check --json -o <private-result> -C . - \
  < <private-prompt> > <private-events>
```

The invocation sets two levels, from launcher to named seat and from named seat to Explorer. Normal Codex session
recording lets the named seat start its Explorer. Keep the local session records and private attempt files private.
The launcher and its children run read-only. The `env` prefix clears the job terminal's identity and stamps the seat, so the git guard never judges the launcher or its children as the job: it holds them to the restricted floor, where reads run and push, pull request publication, claims, startups and branch work are refused. Apps, plugins, memories and web search are off. The configuration override pins the effective approval policy to `never`.

In the prompt, give the launcher the installed seat name, the frozen dispatch and the mode's output contract.
Instruct the launcher to start exactly one native child. Use the installed seat name as the role and a separate task label the runtime
accepts, such as `security_reviewer` for `security-reviewer`. Start with fresh context (`fork_turns: none` where the tool
exposes it) and the requested seat's configured model and effort, or the model the owner named in place of the
configured one. If the runtime rejects the task label, correct the label and retry with fresh context.
Before starting the child, the launcher checks that `spawn_agent` exposes a role parameter (`agent_type`). Where it
does not, it starts no child and replies `Named Codex seat failed: <seat>: spawn_agent has no role parameter`.
Pass the exact frozen assignment as the spawn message, then wait for the child's terminal result without sending it
any further instructions, questions or status prompts. The launcher performs no review or specialist judgment.
The child replies in its final message and receives no output file path because its sandbox is read-only.

Require the requested native identity, terminal completion and the output contract for the requested mode. On success,
the launcher emits a separate progress message, `Named Codex seat completed: <seat> (<native-child-path>)`, for the
events file. It copies the child's final message verbatim as its own final reply, including the seat's completion line.
For a specialist's terminal `Unplanned: <reason>` allowed by its charter, relay the reply verbatim without a
success receipt. The receiving workflow handles the reason with no deliverable. A missing, wrong, failed or
capped child, or any other output that fails the mode's contract, returns `Named Codex seat failed: <seat>: <cause>`
with a nonblank cause and no success receipt. The command's result file holds the relay.

### Private attempt reservation

Before writing any frozen input, prompt, events or result, reserve a fresh attempt directory exclusively below the
verified job checkout. A Home job reserves it below the Home's `.claude/worklog/<name>/` instead, never in the
project's worktree, and verifies each component below the Home root. Verify that each component below the checkout, the
attempt and each separate seat directory is physical and not a symlink or junction. If reservation or containment cannot
be verified, stop before writing, report the reason and leave the review owed. Freeze the inputs and use separate seat
directories for paired reviews.
Privacy means withholding each seat's output and findings from its peer, preserving review independence.

For manual Antigravity on native Windows, verify effective terminal sandboxing before launch to limit terminal
commands' filesystem access. Without that proof, report the seat unavailable. Verification requires evidence beyond
the `--sandbox` flag. Follow the [manual review route](review-routes.md#security-review) for the reviewer's read-only
checkout rules.

### Verify the native result

Take the exact launcher thread ID from the private events and the expected logical child path from the task label.
Use native events or a read-only, exact index lookup to locate the fresh launcher record for this attempt.
Before opening any child record, verify the following in that launcher record.

- The effective `approval_policy` recorded for the launcher is `never`.
- Exactly one successful `spawn_agent` call and its matching native start belong to this launch. Match the requested
  seat and fresh context in the call, and corroborate the logical path and exact child thread ID with the native start
  and the exact lookup. Where the dispatch or start record states model or effort, match it against the requested value;
  require both effective values in the child's completed turn.
- Require the absence of recorded `send_input`, `send_message` and `followup_task` calls.

For a manual paired review, also decode the spawn message and compare its bytes with the frozen assignment,
including whitespace and line endings. An assignment available only as ciphertext leaves that review owed; the runner
refuses it with the cause in [Codex review routes](#codex-review-routes).

Open only that exact child record, once, after the applicable checks pass. This avoids exposing unrelated private
sessions. Missing or contradictory evidence leaves the review owed.
Retry with the same frozen inputs through a standalone route of [Codex review routes](#codex-review-routes) where
one is available and can produce its own exact proof.

If managed Codex configuration puts the index outside the runner's lookup, use the
[manual fallback](../../cross-review/SKILL.md#manual-fallback) on the same frozen inputs. Obtain the same exact
proof from native events or from the index at a location confirmed by the runtime.

Before accepting a result, verify the child's recorded parent and logical path, requested role, effective model and
effort, and successful terminal completion. Compare the exact final message bytes with the result file, allowing only
the line ending added by the output writer. Verify an unplanned return against the same native identity and message.
Missing or contradictory completion, identity, settings or message evidence leaves the result unverified.

#### Codex review routes

The review runner starts each Codex seat, `reviewer` and `reviewer-supplemental`, directly where it can. A seat takes
the first row that fits:

| Situation | Route |
|---|---|
| Herdr on, on Linux, in a Codex Herdr job (`HC_TERMINAL_ID` and `CODEX_THREAD_ID` set) | The pinned profile only (`herdr-direct`). A failed preflight leaves the seat owed with its cause and never downgrades. |
| Not in a Codex Herdr job (a Claude Herdr job included), `herdr` off, or not Linux | `direct-exec`: `codex exec -s read-only` under the seat's charter, model and effort, taken from a coordinated job's verified workflow snapshot or a hand-started session's integration commit. |
| A failed `direct-exec` preflight in a coordinated job or at a Home root | The seat stays owed with its cause and never downgrades. |
| A failed `direct-exec` preflight in a hand-started session outside a Home | The [named read-only seat launcher](#named-read-only-seat-launcher), logged as `<seat>: fallback to named Codex reviewer (<cause>)`. |

Before starting a direct route, the runner checks:

| Check | `direct-exec` | `herdr-direct` |
|---|---|---|
| The exact registered job checkout | yes | yes |
| In a hand-started session, the installed handoff hook blocks on failure, and the committed charter, entrypoints and requested model and effort match the integration checkout | yes | yes |
| In a coordinated job, the verified workflow snapshot supplies the requested charter, model and effort and a handoff hook that blocks on failure, and the integration checkout's hook definition and handoff hook are physical files equal to it | yes | yes |
| Every MCP server is disabled | yes | yes |
| `hooks/list` reports the one project handoff hook active and trusted, and the hook runs with its expected behavior | yes | yes |
| The physical native Codex home and SQLite index pinned | yes | yes |
| The live Herdr binding, the bound terminal's exact Codex executable and the same-job execution receipts | no | yes |
| The effective permission profile and shell policy matching the pinned profile | no | yes |

A `herdr-direct` seat whose native index cannot be pinned stays owed with that cause, never downgraded; a
`direct-exec` seat follows the route table. Each seat's outcome
records its `transport` and its `nativeVerification`: `verified`, `refused` where the run finished but its proof was
refused, or `not-run`.

For Codex seats the runner first decides which kind of session it is in. A coordinated job, marked in its environment
or in Herdr's live record of its launch, reviews from the workflow version that record names. Where the record cannot
be read or disagrees with the environment, or the snapshot is missing, changed, drifted or not on reviewed `main`, the
runner exits 2 with nothing launched: resume the job through the coordinator. A session with no mark is hand-started
and is compared with the integration commit. Where such a session runs in a Herdr terminal whose record cannot be read,
the runner exits 2: run the review again.

On Codex 0.174.0 and later the runtime encrypts the launcher child's assignment, so the launcher route refuses it
with `the runtime encrypted the child assignment, so it cannot be compared with the frozen review dispatch` and the
seat stays owed.

Where the launcher's `spawn_agent` has no role parameter, the launcher route refuses with `the runtime's spawn_agent
has no role parameter, so the launcher cannot start the seat in its role` and the seat stays owed. A child started
without its role never counts as the seat's review: nothing native proves its charter, and the seat's helper limit
does not bind it.

Accept a standalone result only when the exact reserved attempt has a clean native success, the requested role,
prompt, model and effort in the native record, and the exact final review bytes. Refuse an explicit terminal error or a
model reroute reported by Codex, even when the saved review is readable. For an unsuccessful `herdr-direct` launch,
confirm that every reviewer terminal of the failed attempt under the bound Herdr job has finished before retrying or using the
manual route. Retry with the same frozen inputs and a new attempt name.


## 5. Build

On Codex, save the
filled handoff as `.claude/worklog/handoffs/<task_name>.md` in the job worktree, then dispatch with that `task_name`
(letters, digits, `-` and `_` only, starting with the card number, such as `558_s2`, because the hook takes the
saved handoff from whichever of the repository's worktrees holds it, or, in a Codex job a Home launched for an
enrolled project, only from that job's own worktree `worktrees/<project>/job-<card>` under the Home) and the same text
as the message. Dispatch
builders one at a time: the handoff hook refuses a builder dispatch while an earlier one in the session has not yet
started its builder, and its refusal names the record to remove if that dispatch failed. For an owner-requested
opinion asked outside a card, save the handoff the same way in the checkout the session is in, under a task name
beginning `opinion_`.

## 5. Build: waiting

  - Where active instructions require updates within 60 seconds, `wait_agent` with `timeout_ms: 50000` leaves
    headroom after an update; the actual remaining deadline controls.
  - For a process, retain one `exec` cell. Where active instructions require updates within 60 seconds, its first line
    can be `// @exec: {"yield_time_ms": 50000}`. Inside, `tools.exec_command` initially waits at most 30000 milliseconds;
    resume `session_id` with `tools.write_stdin({ session_id, chars: "", yield_time_ms: … })`, bounded by the remaining
    cell/communication interval and tool limits. Inspect each result and finish on `exit_code`. Only after the cell
    yields as running, call `wait` on its cell ID, again within the remaining deadline.

## Pre-approved runs

A pre-approved start from a plain terminal refuses; use the [native Codex app route](runs.md#native-codex-app-run) at the repository root so every card has a visible chat.
