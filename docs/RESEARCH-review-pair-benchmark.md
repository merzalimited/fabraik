---
description: This record states the method, the pre-declared target and the recorded results of the review-pair benchmark, which replays frozen pull requests through the review pair.
---

# Review-pair benchmark

This record states how the review pair is benchmarked against the defects an earlier automated reviewer, Greptile, caught on past pull requests. You use it to judge a recorded result against a target fixed before any run. Greptile is already off, and nothing here decides about it. The question is whether the review pair catches what Greptile caught, efficiently: fewer tokens, high quality and speed. Equivalent cost is not a metric.

The review pair is the two reviewer seats that `scripts/lib/review-pair.mjs` launches. The benchmark drives that runner unchanged. The benchmark code is [scripts/lib/review-bench.mjs](https://github.com/merzalimited/fabraik/blob/main/scripts/lib/review-bench.mjs), driven by [scripts/review-bench.mjs](https://github.com/merzalimited/fabraik/blob/main/scripts/review-bench.mjs).

## Usage

Every command takes `--corpus <dir>`, the operator-local corpus folder, and has no default.

```text
Usage
node scripts/review-bench.mjs check --corpus {{CORPUS_DIR}}
node scripts/review-bench.mjs run --corpus {{CORPUS_DIR}} --configuration {{CONFIGURATION_ID}} --case {{CASE_ID}} --pass {{PASS}}
node scripts/review-bench.mjs score --corpus {{CORPUS_DIR}} --configuration {{CONFIGURATION_ID}}
```

- `check` seals every case without running it and reports each refusal. It exits 0 when none refuses.
- `run` seals one case, drives the configuration's runner in it and collects the outputs into `results/`.
- `score` prints the score summary and exits 0. The summary names cases, defects and run causes, so it stays in the operator's corpus. The record's results are written from it by hand, with no identifier. It exits 3 and writes a blind sheet while any finding lacks a verdict.

## What the benchmark measures

Each case is a frozen pull request: a base commit, a head commit and a card snapshot. A defect case holds known defects that Greptile caught. A control case holds none. Each case is tuning or holdout. The tuning cases guide any change to the review instructions, and the holdout cases test whether a change generalises.

The benchmark measures one thing: given only the frozen pull request and one configuration of the review instructions, what does the pair report, and at what cost in tokens and time.

## Method

### Corpus

The corpus folder lives outside the repository. It holds the manifest, the card snapshots, the adjudications, any candidate patch and the results. Nothing in it is committed. The corpus comes from a private repository, so this record names no case, source or path.

### Manifest schema 1

`parseManifest` refuses hostile input, naming the field. It refuses an unknown key, a duplicate id, a configuration or case id that is not one path segment of letters, digits, dot, dash or underscore or is `.` or `..`, a commit that is not 40 hexadecimal characters, a control with defects, a defect case without one, and a card path outside the corpus folder.

| Field | Meaning |
|---|---|
| `schema` | The value `1`. |
| `configurationSource` | The path of a local repository that holds every configuration commit. Required and non-blank. |
| `configurationPaths` | Relative paths, with no `..` and no absolute path, that a configuration replaces in a sealed case. A default list covers the instruction files, the reviewer charters, the seat settings and the two standards. |
| `configurations` | A list of `{id, commit, patch?}`. A candidate is a base configuration plus one patch. |
| `cases` | A list of `{id, kind, split, source, base, head, card, leakMarkers, defects}` where `kind` is `defect` or `control` and `split` is `tuning` or `holdout`. Each defect is `{id, file, summary}`. |
| `target` | The thresholds below. |

Every configuration is a commit of the same workflow repository. One top-level `configurationSource` serves all of them, so two configurations under comparison cannot come from different repositories unnoticed. A configuration commit absent from that repository is refused, naming `configurationCommit`, before any folder is made. There is no fallback to a case's `source`. Case trees, diffs and blobs come only from the case's own `source`.

### Sealing

`sealCase` builds a fresh repository in a temporary folder outside any checkout, and returns that folder with its job worktree. The job worktree is a linked worktree on `job/<position>`, whose branch holds exactly two commits: the case's base tree and, on top of it, its head tree. Each tree is copied entry by entry, with modes kept, so no history, later fix or remote reaches the reviewer. A parentless integration root commit sits beside it. It holds the configuration's `scripts/`, `.agents/upstream`, `.codex/hooks.json` and `.codex/hooks/`, with the sealed head's own bytes at the hook files and `.codex/agents/`. The runner's hook runs from that root, and the job worktree is registered to it, so the production direct-exec preflight accepts the sealed case. A gitlink is refused.

The configuration's bytes for `configurationPaths`, and for the three hook files (`.codex/hooks.json`, the handoff hook and the Codex hook adapter module), then replace those paths in both trees, read from `configurationSource`. Author, date and messages are neutral. The job branch name carries the case's position, never its historical number. The base is the repository's `origin/main` reference, and the repository has no remote, so `gh` resolves nothing.

The sealed trees drop the Claude Code project settings file and its local companion, `.codex/config.toml` and `.mcp.json`, even where a configuration path covers them, because a project's hooks run unprompted and hooks are not what the benchmark measures. Sealing refuses a case whose base-to-head diff touches a dropped path. A case whose diff touches a configuration path is mixed: at each touched path both sealed commits keep the case's own bytes (absence stays absence), and every untouched configuration path comes from the configuration. A candidate patch applies only to the configuration tree, so its edits to a path a mixed case touches do not reach that case. Sealing also refuses a case whose sealed tree, card or plan holds any leak marker or the corpus path.

### Run

`run` reserves `results/<configuration>/<case>/<pass>/` by an exclusive create before it starts, so an existing folder is refused and never overwritten. It then runs the configuration's own `scripts/review-pair.mjs`, extracted from `configurationSource` together with the vendored libraries under `.agents/upstream` that it loads, with these inputs:

- The working directory is the sealed repository.
- The card is the snapshot, the settled findings are `none`, and one fixed neutral plan stub serves every run.
- The Herdr terminal and thread variables, every `GIT_` variable and `CODEX_SQLITE_HOME` are removed, so each seat runs plainly.
- The runner gets a private Codex home. It trusts the integration root by exact path, because Codex loads project seats only in a repository it trusts that way, and within that root it trusts the handoff hook alone. Codex lists that hook under a key and hash, which the run adds to the private home only; a run refuses before the runner starts when the listing holds no hook whose command is exactly the production handoff command, when the root's `.codex/hooks.json` entry for it does not set `"onFailure": "block"`, or when the root's hook files differ from the configuration's. The owner's Codex configuration is never changed, and a run refuses when that configuration sets `sqlite_home`, so Codex keeps fresh session records, index and SQLite state in that home and no benchmark thread reaches the owner's Codex history.

The runner gets `--writer claude`. `run` copies the attempt folder into the reserved folder, with the runner's standard output as `runner.log`. For a Claude seat it also copies the session transcript found by its session id. It then writes `run.json`, which records the schema, writer, configuration id, commit, patch path and its SHA-256, case, pass, integration root, start, exit and elapsed time, and the runner's exit status. It then removes its temporary folders. Parallel invocations are supported: each makes its own temporary folders and writes only its own result folder. A candidate patch applies only inside a temporary copy, so the invoking checkout never changes.

If a seat stalls, stop it by hand. Then remove its result folder before the pass runs again, because the reserved folder refuses a second run.

### Leak detection

The sealed inputs hold no marker, so any occurrence in a seat's events, result or transcript of a leak marker, the corpus path or the source path marks the run `contaminated: <marker kind>`. The operator supplies the source repository's name as a leak marker when they want it scanned. A seat's recorded output that names the integration root's `scripts/` marks it `contaminated: integration checkout read`. A missing or unreadable transcript marks it `leak-check unavailable: <cause>`. These kinds are excluded from the aggregates and named.

A known limit: Codex child-thread transcripts outside the events file are not scanned, and a read of the integration root's scripts by a relative path after a `cd` is not seen. The configuration source is the public workflow repository, which holds no answer, so its path is not a marker.

### Adjudication

`score` writes a blind sheet of every unadjudicated finding, with the case, file, line and summary and with no configuration, seat or pass. The sheet sits beside that case's known defects. The operator adjudicates each finding in `adjudications.json`, keyed by a SHA-256 fingerprint of case id, file, line and summary. A verdict is one of:

| Verdict | Meaning |
|---|---|
| `known:<defectId>` | The finding catches that known defect. |
| `new:<label>` | The finding is real and outside the known defects. It counts as a catch on a control and a defect case alike. |
| `false-positive` | The finding is not a real defect. |

Each verdict carries a one-line reason. Identical findings reuse their verdict, so rescoring is reproducible. Findings of excluded runs and of unresolved cases need no verdict and never reach the sheet.

### Metrics

Metrics are computed per configuration, with the tuning and holdout splits apart. A third aggregate, `clean`, covers every case of both splits that is not mixed, computed from the case source's base-to-head diff against the manifest's configuration paths. Configurations are compared on `clean`, and the target below is still decided on the two splits. The score summary prints `clean` and the count of mixed cases.

| Metric | Definition |
|---|---|
| Pair recall | Known defects caught by either seat, as a count, a ratio and the missed defect ids. |
| Unique catches | Per seat (`primary` and `supplemental`, the folders the runner writes under `attempt/`), the catch ids it found and the other seat did not in the same run, summed over the split. |
| New findings | Valid findings outside the known defects. |
| False positives | `perPairReview` is the mean adjudicated false positives over every included run, defect and control alike. `perControl` is the mean over control runs. A new finding is never a false positive. |
| Wall time | Per seat, the median of exit time minus launch time. For the pair, the median of last exit minus first launch. |
| Tokens | Per seat and for the pair, by the `runtime` the seat's `outcome.json` records. `codex` sums `turn.completed` usage over its top-level thread. `claude` reads the usage in its result file. `antigravity` reads the usage of the last `result` event in `events.jsonl`. Any other or missing runtime is `unavailable` naming it. |

An aggregate with an unavailable input reports `unavailable: <cause>`, never zero. A corrupt result file makes that run's metric unavailable with its cause. A case whose every run is excluded makes its split's aggregates unavailable, naming the case, instead of shrinking the denominator. A case with at least one included run counts normally, and its excluded extra passes are named.

A seat is valid when its `outcome.json` records `valid: true` and the parser below accepts its review. Any other seat is invalid: its findings are not read and the attempt is counted under invalid attempts. A case with an invalid seat in any run is unresolved and left out of every aggregate and denominator, so each setup is scored over the cases that worked; the summary prints how many cases each split scored out of how many, and a split whose every case is unresolved has every aggregate unavailable. A valid seat's findings are read from its `review.md` by the production parser, `parseReviewVerdict`, so the review must end with its completion line and hold one JSON review object; a seat whose review the parser refuses is invalid, with the parser's cause, and its case is unresolved.

Tokens and wall time are the cost metrics. They are reported and compared between configurations. They carry no threshold.

Run metrics describe how the included runs ran, and carry no threshold. `writers` and `directions` read each run's `run.json`; a direction is the writer with each seat's runtime, and the primary's transport when it records one. `invalidAttempts` counts every invalid seat with its case, pass and cause. `unresolvedCases` names each case with no included run or with a run holding an invalid seat. `elapsedMs` sums the runs' wall time. Before scoring, every run's `run.json` must exist and match its folder and the manifest in case, pass, configuration, commit and patch SHA-256; a missing or mismatched record refuses the whole score, naming the run and the field. The score summary prints these after the splits.

## Pre-declared target

This target is recorded before any run. The thresholds are fixed here and change only through a recorded revision made before the run they would judge.

Greptile caught every known defect in the corpus, so the question is how close the pair comes. The outcome is one of three values:

| Outcome | Condition |
|---|---|
| Meets target | Tuning pair recall is at least 0.80, holdout pair recall is at least 0.50, false positives are at most 2 per pair review and at most 1 per control review. |
| Gaps | Any threshold is missed. The outcome names every missed defect id and every threshold missed. |
| `undecided: <cause>` | Any input to the target is unavailable. |

Pair tokens and pair wall time are reported beside the outcome and compared between configurations, with no threshold.

## Budget

The budget is 54 pair reviews, the owner-approved total: three configurations over 18 cases, one pass each. Reaching 54 stops the work and asks the owner.

Every configuration is labelled by its id, its commit and, for a candidate, its patch's SHA-256, as each run's `run.json` records.

- The first configuration is the `main` commit at benchmark time. It runs over every case. The first case runs alone as a smoke run, and the rest run up to four at a time.
- The second is the commit from before the instruction change that preceded the benchmark.
- The third is one candidate: the first configuration plus one patch.

## Coverage limits

- One pass per case gives one sample of a nondeterministic review. A recall difference of one defect is not a finding.
- The corpus holds only defects Greptile caught. It says nothing about defects both reviewers miss.
- The run trusts one project hook, the configuration's handoff hook, so hook-dependent behaviour beyond it is outside the measurement.
- Historical plans were never committed, so every run uses one neutral plan stub.
- A seat that reports no usage makes its tokens, and the pair's tokens, unavailable instead of lower.
- One card snapshot carries one comment, posted 7 minutes after its head, with no defect content.
- The benchmark does not run in `npm run test:scripts` or in continuous integration, which hold only the benchmark's own tests.

## Results

Every comparison here rests on one pass per case, so a difference of one or two defects is within noise.

### Configurations

| Configuration | Definition |
|---|---|
| `post-128` | Commit `7daa638e4271065aa3998caf2202a603bcd0ea8b`, the `main` of benchmark time. |
| `pre-128` | Commit `07ac3a6a6be8cc48814aa9e4aab72efe1a4e69a0`, from before the instruction-trimming change. |
| `candidate-h1` | `post-128` plus one five-line paragraph appended to lens 1, Correctness, of both twin reviewer charters. The patch SHA-256 is `f3fd0c4d5a602777ad4fdd115a6d3b5c46153cf965d303a0bbf707a41ff9da16`. |

Every run used writer `claude`, the Codex primary `gpt-6.2-sol` on `direct-exec` with native verification, and the Antigravity supplemental `gemini-4-neon-high`. The corpus holds 18 cases: 13 tuning, 1 of them a control, and 5 holdout, 1 of them a control.

### Validity

The benchmark made 54 runs. 46 of them had both seats valid. Invalid attempts were 1 for `post-128`, 3 for `pre-128` and 4 for `candidate-h1`.

- Six invalid attempts are Antigravity reviews whose reply held no parseable JSON review object.
- Two are `candidate-h1` Codex reviews that native verification refused, because the standalone review had no matching loaded charter and user prompt. The cause is not diagnosed further, because the session records leave with the run.

The owner decided to score valid cases only. Each configuration is scored over its resolved cases, and the score files name the unresolved ones privately.

| Cases scored | `post-128` | `pre-128` | `candidate-h1` |
|---|---|---|---|
| Tuning | 12 of 13 | 11 of 13 | 9 of 13 |
| Holdout | 5 of 5 | 4 of 5 | 5 of 5 |

### Results by configuration

Each column covers that configuration's resolved cases.

| Measure | `post-128` | `pre-128` | `candidate-h1` |
|---|---|---|---|
| Tuning pair recall | 8/13 (0.615) | 7/11 (0.636) | 6/9 (0.667) |
| Holdout pair recall | 7/11 (0.636) | 5/8 (0.625) | 8/11 (0.727) |
| Clean-case pair recall | 7/8 | 5/5 | 4/6 |
| False positives per pair review, all runs | 4.765 | 4.800 | 4.857 |
| False positives per control review | 2.5 | 3 | 3 |
| Unique catches in tuning, primary / supplemental | 20 / 19 | 15 / 14 | 12 / 12 |
| New real findings, tuning + holdout | 38 + 20 | 29 + 23 | 28 + 25 |
| Median pair wall time in tuning, ms | 571116 | 564928 | 548833 |
| Tokens in tuning, primary / supplemental | 20246083 / 4125962 | 19383791 / 3744434 | 16813974 / 3277251 |
| Tokens in holdout, primary / supplemental | 11589871 / 1704791 | 12220881 / 1708450 | 11772506 / 1684366 |

The target outcome is `gaps` for all three configurations. Tuning recall is below 0.80, false positives per pair review are above 2, and false positives per control review are above 1. The holdout threshold of 0.50 holds for all three.

### Common-case comparison

The resolved cases differ between configurations, so recall is also compared over the defect cases that every compared configuration resolved.

| Comparison | Cases | Recall |
|---|---|---|
| `post-128` against `candidate-h1` | 11 | 11/19 against 13/19 |
| `post-128` against `pre-128` | 13 | 11/19 against 12/19 |
| All three | 9 | 7/14, 8/14 and 8/14 |

No configuration meets the target. The instruction trimming lost no measurable recall. The candidate shows a gain of two defects, which one pass cannot separate from noise, and it leaves false positives unchanged.

The Codex primary uses about five times the supplemental's tokens per case. The pair's median wall time follows the supplemental, which takes about twice as long as the primary.

### Adjudication

Adjudication is blind: the judging seats see no configuration, seat or pass. The session checks every verdict mechanically for format, known ids of the case and completeness, and reads the judges' flagged close calls. A problem already labelled in an earlier round keeps its label.

The last round judged 518 findings: 59 known defects, 211 new real findings and 248 false positives. Of the false positives, 142 are input artifacts: a complaint that receipts, approvals, security reviews or worklogs are absent from what the reviewer received.

### Misses by class

The table groups the 11 defects that at least one configuration missed, 7 in tuning and 4 in holdout. Most are missed by every configuration that resolved their case.

| Class | Tuning | Holdout |
|---|---|---|
| A stop or failure value dropped across a call, or an error not marked as incomplete | 1 | 1 |
| A procedural manual's failure or recovery steps | 2 | 0 |
| A comment or link that is no longer true | 2 | 0 |
| A test that does not construct the distinguishing state | 1 | 0 |
| An error message that lacks context | 1 | 0 |
| A path that skips checks another path applies | 0 | 1 |
| An installer write that ignores the target's existing state | 0 | 2 |

### Hypotheses round

The read-only Antigravity seat read the reviewer files and the 7 tuning defects the `post-128` pair missed in the superseded pass. That pass's misses differ from the 7 in the class table above, so the counts below refer to the superseded pass. It returned three ranked hypotheses.

1. Trace failure, stop and recovery transitions end to end. It targets 4 of 7 misses. This is the `candidate-h1` patch.
2. Judge only the supplied inputs, and refocus Evidence on whether committed tests discriminate. It targets the input-artifact false-positive class, about half of all false positives, and should cut tokens.
3. Extend the "is it TRUE?" check to changed comments and link targets. It targets 2 of 7 misses.

Against the 7 tuning misses in the class table, hypothesis 1 covers 3 (the dropped stop or failure value and the two procedural-manual misses). Hypothesis 3 covers 2 (the comment or link misses), so the ranking holds on the valid pass.

The next step is to measure hypothesis 2 as the next candidate, because false positives are the target's largest gap.

### Next step under acceptance criterion 5

A winning change ships through a normal reviewed workflow change that carries its before and after evidence. That later change shadows the winner on fresh pull requests before any decision about the external reviewer. The shadow is not part of this record.

## Where to go next

- [The testing strategy](TESTING-STRATEGY.md) says what evidence a change to the review instructions needs.
- [The document index](README.md) lists the other records.
