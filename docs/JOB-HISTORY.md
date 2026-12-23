---
description: Job history keeps one content-free record per workflow event of each job, on your machine and outside the checkout. This page covers the setting, the v1 record format, where the files live, how to delete them and what the records cannot show.
---

# Job history

Job history appends one short record each time a job passes a workflow event, such as its claim, its first build or its
merge, and one check summary for each logged run. The records sit in one file per job on your machine, outside the checkout. A reader derives each phase's
timestamps from them. The records hold no prompt, transcript, issue title or absolute local path.

To turn it on, add the key to `.agents/factory-settings.json`:

```json title="JSON"
{ "version": 1, "seats": {}, "jobHistory": true }
```

With the key on, a job's first `verify` run writes a line like this to its file:

```json title="Output"
{"schema":1,"event":{"value":"verify","source":"observed"},"phase":{"value":"verify","source":"observed"},"at":{"value":"2026-01-05T10:20:00.000Z","source":"observed"},"repository":{"value":"example-owner/example-repo","source":"observed"},"issue":{"value":42,"source":"observed"}}
```

| Entry | What it gives |
|---|---|
| [The setting](#the-setting) | How to turn it on and off |
| [Where the files live](#where-the-files-live) | The path, the permissions and the storage refusals |
| [Delete the history](#delete-the-history) | How to remove one job, one repository or everything |
| [The v1 record](#the-v1-record) | The line rules, keys, provenance and canonical bytes |
| [The check summary](#the-check-summary) | The fields and limits of a `check` record |
| [Read a file](#read-a-file) | The problem kinds and the golden fixture |
| [Events](#events) | What each event is and which command records it |
| [Concurrency](#concurrency) | What parallel writers can leave behind |
| [Failure line](#failure-line) | The one line a refused record prints |
| [Coverage limits](#coverage-limits) | What the records do not show |

## The setting

The key is `"jobHistory": true` in `.agents/factory-settings.json`. It is off when the key is left out or `false`. The
recorder reads the key from the checkout the command runs in. [The settings reference](INSTALL-SETTINGS-REFERENCE.md#keys)
lists every key.

Turning the key off stops new records and deletes nothing. Files already written stay until you delete them.

## Where the files live

Each job has one file:

```text title="Path"
<state root>/fabraik/job-history/github.com/<owner>/<name>/<issue>.jsonl
```

The state root is `XDG_STATE_HOME` when that variable holds an absolute path, and `~/.local/state` otherwise. The
repository folder is the lower-case `owner/name` of the GitHub origin.

- The recorder creates each missing folder with mode 0700 and the file with mode 0600, so only your account reads them.
- The recorder refuses a state root that is, or sits below, a folder holding a Git checkout. If your home folder is a
  checkout, set `XDG_STATE_HOME` to a folder outside it.
- Keep the state root on a local filesystem. The recorder does not check, and a network filesystem may not honour
  append writes.
- Nothing rotates or prunes the files.

## Delete the history

Deletion is yours to do. Each command removes only what its path names:

```bash title="Terminal"
# Every job of every repository
rm -r "${XDG_STATE_HOME:-$HOME/.local/state}/fabraik/job-history"
# Every job of one repository
rm -r "${XDG_STATE_HOME:-$HOME/.local/state}/fabraik/job-history/github.com/{{OWNER}}/{{NAME}}"
# One job
rm "${XDG_STATE_HOME:-$HOME/.local/state}/fabraik/job-history/github.com/{{OWNER}}/{{NAME}}/{{ISSUE}}.jsonl"
```

These commands assume `XDG_STATE_HOME` is unset or an absolute path, the same rule the recorder applies. A later
event of a job whose file you deleted writes a fresh file with only the later records.

## The v1 record

A file holds one JSON object per line. Each line ends in LF and holds at most 1024 bytes. Keys appear in this order,
and a key with no value is left out:

| Key | Value | Present |
|---|---|---|
| `schema` | The bare integer `1`, with no provenance | Always |
| `event` | One of `claim`, `start`, `build`, `verify`, `review`, `deliver`, `merge`, `closeout`, `check` | Always |
| `phase` | `plan` for `start`, and the event's own name for `build`, `verify`, `review` and `deliver` | Only on those five events |
| `at` | `YYYY-MM-DDTHH:MM:SS.sssZ`, from the local clock | Always |
| `repository` | Lower-case `owner/name`; each part matches `[a-z0-9._-]{1,100}` and is not `.` or `..` | When known |
| `issue` | A positive safe integer, the job's card number | When known |
| `parent` | A positive safe integer, the parent card | When the claim read one |
| `pr` | A positive safe integer, the pull request | On `deliver` and `merge`, once GitHub confirmed its head is `job/<issue>` in the same repository |
| `runtime` | `claude` or `codex` | With `session` only |
| `session` | A Claude Code session UUID v4, or a Codex root thread ID | With `runtime` only |
| `check` | The check summary of [the check summary](#the-check-summary) | On `check` only; never with `phase`, `parent` or `pr` |

Every key except `schema` holds an object, `{"value":V,"source":"observed"}` or `{"value":V,"source":"declared"}`:

- `observed` means the recorder read the value from Git, a verified GitHub read, the clock, the environment or a hook
  envelope. `event`, `phase`, `at`, `pr` and `check` are always observed.
- `declared` means the value came from a command argument or workflow configuration, such as the board configuration
  or the Herdr card label.

The recorder sets `runtime` and `session` from `CLAUDE_CODE_SESSION_ID`, `CODEX_THREAD_ID` or the hook envelope's
session ID. It leaves both out if both variables are set or the ID does not have its runtime's form.

The recorder writes the canonical bytes: `JSON.stringify` of the record with keys in the order above, then LF. A
reader accepts a line only if its bytes equal that serialization of its parsed value. Reordered keys, duplicate keys
and extra whitespace are therefore problems.

The recorder never writes a prompt, a transcript, an issue title or an absolute local path. The record has no field
for them, and the writer refuses any key or value outside the table.

## The check summary

A `check` record summarises one logged run of [`run-log`](../src/scripts/run-log.mjs). Its top-level `at` is the instant the
run's receipt gives for its end. The `check` key holds the summary, and `check.started` is the run's start instant. The
summary's keys appear in this order, and a key with no value is left out:

| Key | Value | Present |
|---|---|---|
| `started` | An instant in the `at` form | Always |
| `elapsedMs` | A non-negative safe integer, the run's elapsed milliseconds rounded | Always |
| `command` | The command's own outcome: an integer from 0 to 4294967295, `killed`, `spawn-failed` or `timed-out` | Always |
| `receipt` | The exit code the receipt line records, `killed`, `spawn-failed`, `timed-out`, or `not-written` when run-log appended no receipt line | Always |
| `tests` | An object of `pass`, `skip`, `todo`, `cancelled` and `fail`, in that order, each a non-negative safe integer | Only when the outcomes were read, which needs a plain `node --test` command or an `--exact-test` Vitest, Playwright, Supabase pgTAP or `cargo test` run in the form `docs/TESTING-STRATEGY.md` gives |
| `head` | The commit before the run, 40 lower-case hex characters | When known |
| `diff` | `none`, or the fingerprint of the uncommitted changes before the run, 16 lower-case hex characters | When known |
| `evidence` | The first 16 lower-case hex characters of the SHA-256 of the receipt line | Unless `receipt` is `not-written` |

No key holds a label, argument, reason, output or path. Every value is a number, a word from a fixed list, or a hex or
time pattern.

The summary has three limits:

- `evidence` matches a receipt line quoted in the worklog or a pull request body. The hash covers the receipt line
  without its LF and without the `reasons:` line that may follow it.
- `head` and `diff` describe the starting state, sampled before the command runs.
- The field bounds keep every valid check record under the 1024-byte line limit.

## Read a file

[`scripts/lib/job-history.mjs`](../src/scripts/lib/job-history.mjs) exports `parseJobHistory(text)`, which returns the
records and one numbered problem for each line that is not a record. It checks each line in this order and reports the
first problem:

| Kind | When |
|---|---|
| `oversize` | The line is over 1024 bytes |
| `malformed` | The line is not JSON, not an object, or has no integer `schema` |
| `unsupported-schema` | The integer `schema` is not 1 |
| `invalid` | A key, value or provenance breaks the table in [the v1 record](#the-v1-record) |
| `noncanonical` | The line is a valid record whose bytes differ from the canonical serialization |
| `unterminated` | Text follows the last LF |

An empty line holds no record and is skipped, with no problem reported.

A consumer reads only lines that pass. It treats a line of another schema version as a problem, never as a record, and
reads the lines around a malformed one. A reader of the v1 format ignores a version it does not know and does not guess
its meaning.

[`scripts/lib/job-history.golden.jsonl`](../src/scripts/lib/job-history.golden.jsonl) is the contract a consumer checks
against. Its lines 1 to 8 are one valid record of each event, and line 9 is a valid `check` record. Lines 10 to 17 are bad lines,
with the problems `malformed`, `unsupported-schema`, `invalid` three times, `noncanonical`, `oversize` and
`unterminated`, in that order.
[Its test](../src/scripts/lib/job-history.test.mjs) pins the parse of the file.

## Events

Each event except `check` is recorded once per job. `deliver` and `merge` are recorded once per pull request. The recorder reads the
file before it appends and writes nothing for an event already there.

| Event | Recorded when | Recorded by |
|---|---|---|
| `claim` | The board claim succeeds | `board-claim` |
| `start` | Job creation succeeds, home startup included | `resume-start` |
| `build` | Claude Code admits the first builder dispatch, or Codex binds the first builder's handoff | The builder handoff hook of each runtime |
| `verify` | The first logged run starts | `run-log` |
| `review` | The first seat of a review pair launches | `review-pair` |
| `deliver` | The native queue admits the pull request, the held route's delivery read finds it open, or the merge watch starts on the ordinary or held route | The Herdr coordinator, `merge-watch` |
| `merge` | The pull request is verified as merged | The Herdr coordinator, `merge-watch` |
| `closeout` | Local cleanup removes the job's worktree and branch and retains nothing | `closeout-cleanup` |
| `check` | Every logged run ends, after its receipt is written or refused | `run-log` |

A phase runs from its record to the next record that carries a `phase`, so a reader derives phases from consecutive
records. The `start` record opens `plan`, which covers the plan and the setup before it. `claim`, `merge`, `closeout` and `check` carry no phase.

## Concurrency

The recorder writes each line with one `writeSync` to a file opened for append. After a short write, it tries one more
write of LF, so the fragment becomes its own bad line and the next record parses.

- Two commands racing can both pass the read and both append. A file can then hold a duplicate record. A reader takes
  the earliest.
- A recorder that reads while another write is only partly visible prefixes its line with LF. The file can then hold
  an empty line, which the reader skips.
- A fragment written at the same instant as another append can merge with that line. The reader reports the merged
  line as a problem. A later command records a lost once-per-job event again; a lost `check` record stays lost.
- Timestamps come from the local clock of the machine that wrote the line, so they can disagree across machines.

## Failure line

A recorder that cannot write prints one line and carries on:

```text title="Output"
job history: not recorded (<event>): <cause>
```

The line goes to standard error. On the Claude Code builder hook it goes in the hook's `systemMessage`. On the Codex
builder start, a failure moves the builder context into `additionalContext` beside the `systemMessage`.

The cause is one of these:

| Cause | Meaning |
|---|---|
| `settings-unreadable` | The checkout's settings file could not be read |
| `not-a-github-origin` | The checkout has no GitHub origin to name the repository |
| `state-root-in-checkout` | The state root is, or sits below, a checkout |
| `redirected-folder` | A history folder is a link or not a folder |
| `not-a-regular-file` | The history file is not a regular file with one link |
| `read-failed` | The recorder could not read the state root or the file |
| `write-failed` | The recorder could not create a folder, open the file or write |
| `short-write` | A write stopped part way and the recorder ended the fragment |
| `module-unavailable` | The recorder module could not be loaded |

`read-failed`, `write-failed` and `short-write` can end with an error code such as `EACCES`. An unexpected error
reports as `write-failed`. The line never prints a path, a setting value or an error message. A failed record never
changes a command's exit code or output.

A hook or script installed without the history module prints the `module-unavailable` line. `run-log` prints it for `verify`
and for `check` on every run in such a copy, even with history off.

## Coverage limits

The records show less than the whole job:

- Planning has no event of its own, so `start` opens the `plan` phase.
- `deliver` begins at queue admission, the held route's first delivery read or merge-watch start, not when the pull
  request opens. A route with none of these, such as a direct push to `main`, records no `deliver` or `merge`.
- `verify` marks the first logged run of any kind. Under strict construction that is the first expected-red run inside
  `build`, and a check logged before the first builder dispatch puts `verify` before `build`.
- `closeout` is recorded only when local cleanup removed the worktree. A cleanup that only removed the branch, or kept
  anything, records none.
- A Claude Code `build` is an admitted dispatch, not a proven start. A dispatch without an absolute working folder
  records nothing.
- An `issue` is observed only when the recorder reads it from a `job/<N>` branch. Otherwise the caller declares it.
- A review run whose every seat is owed records no `review`.
- The recorder defends against a swap between its read and its open. It makes an `lstat` after each folder creation,
  checks the parent folder's identity, counts the file's links after the open and opens with `O_NOFOLLOW`. This page
  describes these defences and does not claim a test of each.
- A run interrupted before its command starts, or a run-log crash, records no `check`.
- `receipt` can show a written line while run-log exits 1 because printing that line failed.
- `tests` covers only plain `node --test` runs and `--exact-test` Vitest, Playwright, Supabase pgTAP and `cargo test` runs.

## Next steps

- [The settings reference](INSTALL-SETTINGS-REFERENCE.md#keys) lists every key of the settings file.
- [The document index](README.md) names every other page.
