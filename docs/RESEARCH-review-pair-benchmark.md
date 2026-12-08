---
description: This record states the method and the pre-declared target of the review-pair benchmark, which replays frozen pull requests through the review pair. Its Results section stays empty until a run is recorded.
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
- `score` prints the public summary and exits 0. It exits 3 and writes a blind sheet while any finding lacks a verdict.

## What the benchmark measures

Each case is a frozen pull request: a base commit, a head commit and a card snapshot. A defect case holds known defects that Greptile caught. A control case holds none. Each case is tuning or holdout. The tuning cases guide any change to the review instructions, and the holdout cases test whether a change generalises.

The benchmark measures one thing: given only the frozen pull request and one configuration of the review instructions, what does the pair report, and at what cost in tokens and time.

## Method

### Corpus

The corpus folder lives outside the repository. It holds the manifest, the card snapshots, the adjudications, any candidate patch and the results. Nothing in it is committed. The corpus comes from a private repository, so this record names no case, source or path.

### Manifest schema 1

`parseManifest` refuses hostile input, naming the field. It refuses an unknown key, a duplicate id, a commit that is not 40 hexadecimal characters, a control with defects, a defect case without one, and a card path outside the corpus folder.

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

`sealCase` builds a fresh repository in a temporary folder outside any checkout. It holds exactly two commits: the case's base tree and its head tree. Each tree is copied entry by entry, with modes kept, so no history, later fix or remote reaches the reviewer. A gitlink is refused.

The configuration's bytes for `configurationPaths` then replace those paths in both trees, read from `configurationSource`. Author, date and messages are neutral. The branch name carries the case's position, never its historical number. The base is the repository's `origin/main` reference, and the repository has no remote, so `gh` resolves nothing.

The sealed trees drop the Claude Code project settings file and its local companion, `.codex/config.toml` and `.mcp.json`, because a project's hooks run unprompted and hooks are not what the benchmark measures. Sealing refuses a case whose base-to-head diff touches a dropped path. A case whose diff touches a configuration path is mixed: at each touched path both sealed commits keep the case's own bytes (absence stays absence), and every untouched configuration path comes from the configuration. A candidate patch applies only to the configuration tree, so its edits to a path a mixed case touches do not reach that case. Sealing also refuses a case whose sealed tree, card or plan holds any leak marker or the corpus path.

### Run

`run` reserves `results/<configuration>/<case>/<pass>/` by an exclusive create before it starts, so an existing folder is refused and never overwritten. It then runs the configuration's own `scripts/review-pair.mjs`, extracted from `configurationSource` together with the vendored libraries under `.agents/upstream` that it loads, with these inputs:

- The working directory is the sealed repository.
- The card is the snapshot, the settled findings are `none`, and one fixed neutral plan stub serves every run.
- The Herdr terminal and thread variables are removed, so each seat runs plainly.
- The runner gets a private Codex home trusting only the sealed repository, because Codex loads project seats only in a repository it trusts by exact path; the owner's Codex configuration is never changed, and Codex keeps fresh session records and index in that home, so no benchmark thread reaches the owner's Codex history.

`run` copies the attempt folder into the reserved folder. For a Claude seat it also copies the session transcript found by its session id. It then removes its temporary folders. Parallel invocations are supported: each makes its own temporary folders and writes only its own result folder. A candidate patch applies only inside a temporary copy, so the invoking checkout never changes.

### Leak detection

The sealed inputs hold no marker, so any occurrence in a seat's events, result or transcript of a leak marker, the corpus path, the source path or the source repository name marks the run `contaminated: <marker kind>`. A missing or unreadable transcript marks it `leak-check unavailable: <cause>`. Both kinds are excluded from the aggregates and named.

A known limit: Codex child-thread transcripts outside the events file are not scanned. The configuration source is the public workflow repository, which holds no answer, so its path is not a marker.

### Adjudication

`score` writes a blind sheet of every unadjudicated finding, with the case, file, line and summary and with no configuration, seat or pass. The sheet sits beside that case's known defects. The operator adjudicates each finding in `adjudications.json`, keyed by a SHA-256 fingerprint of case id, file, line and summary. A verdict is one of:

| Verdict | Meaning |
|---|---|
| `known:<defectId>` | The finding catches that known defect. |
| `new:<label>` | The finding is real and outside the known defects. It counts as a catch on a control and a defect case alike. |
| `false-positive` | The finding is not a real defect. |

Each verdict carries a one-line reason. Identical findings reuse their verdict, so rescoring is reproducible. Findings of excluded runs need no verdict.

### Metrics

Metrics are computed per configuration, with the tuning and holdout splits apart. A third aggregate, `clean`, covers every case of both splits that is not mixed, computed from the case source's base-to-head diff against the manifest's configuration paths. Configurations are compared on `clean`, and the target below is still decided on the two splits. The public summary prints `clean` and the count of mixed cases, and no case detail.

| Metric | Definition |
|---|---|
| Pair recall | Known defects caught by either seat, as a count, a ratio and the missed defect ids. |
| Unique catches | Per seat (`primary` and `supplemental`, the folders the runner writes under `attempt/`), the catch ids it found and the other seat did not in the same run, summed over the split. |
| New findings | Valid findings outside the known defects. |
| False positives | `perPairReview` is the mean adjudicated false positives over every included run, defect and control alike. `perControl` is the mean over control runs. A new finding is never a false positive. |
| Wall time | Per seat, the median of exit time minus launch time. For the pair, the median of last exit minus first launch. |
| Tokens | Per seat and for the pair, by the `runtime` the seat's `outcome.json` records. `codex` sums `turn.completed` usage over its top-level thread. `claude` reads the usage in its result file. `antigravity` reads the usage of the last `result` event in `events.jsonl`. Any other or missing runtime is `unavailable` naming it. |

An aggregate with an unavailable input reports `unavailable: <cause>`, never zero. A corrupt result file makes that run's metric unavailable with its cause. A case whose every run is excluded makes its split's aggregates unavailable, naming the case, instead of shrinking the denominator. A case with at least one included run counts normally, and its excluded extra passes are named.

A seat's findings are read as the reviewer charters' output contract writes them: the last fenced code block when the review holds one, otherwise the whole text with its trailing `review delivered in full` line removed, parsed as JSON; a review with no parseable JSON makes that seat's metrics unavailable.

Tokens and wall time are the cost metrics. They are reported and compared between configurations. They carry no threshold.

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

The budget is staged, with about 36 pair reviews in all. Reaching 36 stops the work and asks the owner.

- Stage 1 runs one configuration, the current `main`, over about 12 cases: 8 to 9 defect cases, 2 controls and 2 holdout cases. It runs one pass. The first case runs alone as a smoke run, and the rest run up to four at a time.
- Stage 2 runs only if stage 1 misses a known tuning defect. It adds the configuration from before the instruction change that preceded the benchmark, and one candidate, over the same cases, one pass each.
- If stage 1 misses no tuning defect, stage 2 does not run. The record then says that no earlier-configuration result exists and that no missed defect grounds a hypothesis.

## Coverage limits

- One pass per case gives one sample of a nondeterministic review. A recall difference of one defect is not a finding.
- The corpus holds only defects Greptile caught. It says nothing about defects both reviewers miss.
- The sealed repositories carry no project hooks, so hook-dependent behaviour is outside the measurement.
- Historical plans were never committed, so every run uses one neutral plan stub.
- A seat that reports no usage makes its tokens, and the pair's tokens, unavailable instead of lower.
- The benchmark does not run in `npm run test:scripts` or in continuous integration, which hold only the benchmark's own tests.

## Results

No run has been recorded yet. This section stays empty until the first run, and the target above is then judged against it.

## Where to go next

- [The testing strategy](TESTING-STRATEGY.md) says what evidence a change to the review instructions needs.
- [The document index](README.md) lists the other records.
