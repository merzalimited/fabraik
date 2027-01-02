# Fabraik testing strategy

This document owns two questions: which evidence a claim needs, and the executed bar that evidence must clear.
The `tdd` skill owns the shared evidence rules every repository keeps (test labels, the declared-failure route, the
discrimination proof and receipts), and this document adds Fabraik's modes, observers, subject floors and suites.
The `resume` skill owns the mechanics (when each check runs and how its result is recorded),
[CODING-STANDARDS.md](CODING-STANDARDS.md) owns how the code itself is written, and
[AI-WORKFLOW.md](../workflow/AI-WORKFLOW.md) owns the teaching narrative. On a conflict, the mechanics authorities and
the `tdd` skill win on their own rules, and this document wins on evidence selection and subject floors. This
document is the one authority for the fail-loud invocation rule.

## 1. The decision path

1. **Name the claim.** A test protects one observable behaviour or invariant; "production code was added" is
   not a claim. Test count and coverage percentage are not correctness targets, because every test is
   recurring cost.
2. **Choose the cheapest valid observer.** Take the route in section 2 that can actually observe the named
   claim, not the most impressive one available.
3. **Add a real-boundary proof only for distinct boundary risk.** The risk being retired is that the wiring is
   dishonest, not that a quota is unmet.
4. **Keep the oracle independent.** Expected values come from requirements, canon, a hand-worked example, or
   a known-good fixture, never a copy of the production calculation. The implementing agent's own new test
   is never the sole oracle for its own implementation; independence concerns the expected-value source, supported
   by the discrimination proof selected below and fresh review, not a different actor for every run.
5. **Prove discrimination, not activity.** Valid evidence accepts the intended behaviour, rejects a plausible
   wrong behaviour, and still accepts an equivalent correct implementation. Select the discrimination proof the
   `tdd` skill sets: qualifying ordinary pre-fix red/unchanged-test green, an executed mutation, or a declared alternative.
   A list of inputs the code handles the same way is one behaviour, not one proof per input. Preservation uses
   existing evidence for an unchanged protected contract and invents no new test or mutation ceremony.
6. **Bound the feedback.** The green-slice checks of section 6 between slices; the applicable integrated evidence once at
   convergence; a further broad rerun needs a named reason — changed evidence, an invalidated environment, or
   an investigated flake. An earlier run of the full suite in the same job, under any run-log label, needs a named
   reason too, given through `RUN_LOG_RERUN_REASON`. A commit added after convergence is changed evidence only for the checks section 6 reruns
   for it, by its table or by the recorded investigation of a path the table does not cover; an invalidated
   environment stays a reason of its own. The mechanics live in the `resume` skill.
7. **Stop or escalate.** When retries stop producing new information, stop. An automated-judge
   failure fails loudly and is diagnosed first as a possible test-oracle defect (wording, timing,
   stale fixture) before it is treated as an implementation defect; an unavailable observation is unavailable
   evidence, never a pass. Before fresh review, log each new or strengthened test's focused evidence through
   `node scripts/run-log.mjs`. Record the intended full test identities, including their files, in the handoff
   before the run. Select `node --test` tests with
   `node scripts/run-log.mjs --exact-test "<title>" <label> -- node --test <files>`, one `--exact-test` for each named
   test that supports one coherent claim, where `<title>` is the test's own name or its suite names and its name joined
   by spaces. A named test covers the `t.test()` subtests it runs, so name the parent test to run them. Run-log escapes
   each title and exits non-zero when a named test matched nothing, matched more than once, or was skipped or marked
   todo, when two titles named the same test, or when an unnamed test ran. Select one Vitest test with `node
   scripts/run-log.mjs --exact-test "<title>" <label> -- npx vitest run <file> -t "<pattern>" --reporter=<reporter>`:
   one title, the test file straight after `run`, and the reporter the project uses named before any `--`, because a
   reporter given on the command line replaces the configured ones. Run-log adds its own silent reporter and records the
   test's outcome only when exactly that one test ran from that file, outside watch mode and report replay; otherwise
   the receipt reads `tests=unread` and an otherwise successful exit becomes exit 1. A command outside that form under
   `--exact-test` is refused before it starts, with exit 2, no receipt, and a message naming the runner. A Vitest
   command without `--exact-test` runs as written and records `tests=unread`. Pre-review accepts a Vitest mutation only
   when all three receipts recorded the same test as the declared one. Select one Playwright test with exactly `node
   scripts/run-log.mjs --exact-test "<title>" <label> -- npx playwright test <file> --reporter=<reporters> --grep
   <pattern>`, optionally ending with `--project=<name>`: `<reporters>` names only `list`, `line`, `dot`, `junit`,
   `null`, `github` or `blob`, comma-separated without spaces, the pattern does not start with `-`, the project name
   holds no `*`, none of `PW_TEST_REPORTER`, `PWTEST_WATCH` or `PWPAUSE` is set, and Playwright's debug setting does
   not enable its inspector. Run-log adds Playwright's JSON reporter, writing into its run folder, and records the
   test's outcome, with its project and describe titles, only when exactly that one test ran one attempt from that
   file, in the named project when one is named, and passed or failed; a flaky, retried or expected-to-fail test, more
   than one project, or a report over 1 MiB reads `tests=unread`. The refusal, unread and pre-review rules above for
   Vitest apply to Playwright alike. Select one pgTAP assertion of the running local Supabase database with exactly
   `node scripts/run-log.mjs --exact-test "<description>" <label> -- npx supabase test db <file> --debug`, or the same
   without `npx`: one test file, and `--debug`, which makes the Supabase command line print every assertion. `<description>`
   is the assertion's own description and holds no `#`. The whole file runs. Run-log reads the command's standard output,
   which it does not print, discards the command's error output, and records the named assertion's outcome, with its
   number and the file's plan, only when that output is one complete pg_prove run of that file: one plan matching the
   assertions that ran and the summary's counts, numbered in order, no skip, todo, bail out or `#` in any assertion
   line, exactly one assertion with that description and no comment line continuing it, and either no failure under
   exit 0 or exactly one failure, the named assertion, under exit 1; otherwise, or when the output passes 1 MiB, the
   receipt reads `tests=unread`. A database or runner that fails before printing that run reads `tests=unread` too; run
   the command directly to see why. Supabase command line 3.7.0 with its pg_prove 3.36 image on Linux is the verified
   form. The refusal, unread and pre-review rules above for Vitest apply to pgTAP alike. Select one Rust test of the
   default libtest harness with exactly `node scripts/run-log.mjs --exact-test "<path>" <label> -- cargo test --locked
   --package <name> --lib -- --exact <path>`: `<path>` is the test's full module path, such as `tests::adds_one`, and is
   also the title. `--package <name>`, no pattern, is always required, because a workspace's default package can change
   between runs and the red could then come from another package. In place of `--lib`, which selects the library's own
   tests, name one other target with `--bin <name>` or `--test <name>`, no pattern: exactly one is required, so with the
   package named every receipt of a mutation comes from the same test binary. `cargo` may be followed by `+<toolchain>`,
   `--locked` may be left out, `--manifest-path <path>` may stand straight before `--package`, and `--ignored` may come
   last for a test marked `#[ignore]`; no other word or order is accepted, a filter before `--` included. Run-log shows
   cargo's error output as it comes and its standard output once the command ends, and records the test's outcome only
   when that output is one whole libtest run in which exactly that one test ran, and passed under exit 0 or failed under
   exit 101. A compile failure, no test, an ignored test, text printed around or imitating libtest's own lines, or
   output over 1 MiB reads `tests=unread`. Cargo 1.98.1 on Linux is the verified form. The refusal, unread and
   pre-review rules above for Vitest apply to cargo alike. Those are the runners whose outcomes run-log reads: `node
   --test`, Vitest, Playwright, pgTAP through the Supabase command line, and libtest through `cargo test`. Any other
   runner's receipt reads `tests=unread`, and pre-review refuses its red run by name as an unsupported runner. For a
   Vitest, Playwright, pgTAP or cargo red run outside its form, pre-review says instead that run-log reads that runner
   only under `--exact-test`. Select any other runner's tests with its native exact selector and check the selection
   yourself: zero, missing, skipped, or unintended
   tests make the evidence incomplete and fail verification. Report each intended test's actual result. Whether a
   `strict-tdd` red run that selected unintended tests still shows its red came first is a question for the chronology
   audit in `resume`, never a discrimination proof. Keep individual
   diagnostic runs where needed. Grouped evidence follows the per-claim red-then-green cycle in `strict-tdd`: use
   the smallest focused set of cases needed to expose one coherent claim, which may contain related material
   behaviours or cases, as the `tdd` skill defines. Invoke fail-loud scripts directly: their own exit status is
   authoritative, never a filtered pipeline's status.

## 2. Evidence routes

Prefer interaction tests at the real interface.

| Concern | Cheapest valid observer | What it does not prove |
|---|---|---|
| Pure calculation or policy | A direct `node --test` unit test on the extracted function | Nothing about whether any caller is wired to it |
| Command or subprocess wrapper | A unit test on the extracted logic plus the smallest representative positive and negative wire proof, per the Test economics standard in [CODING-STANDARDS.md](CODING-STANDARDS.md) | Nothing about a caller's real environment, credentials, or platform |
| Repository or storage boundary | A real temporary repository or fixture whose isolation is demonstrated by a contaminating scenario rather than asserted | Nothing about product behaviour built on top of the stored state |
| Structural, generated-artifact, documentation, privacy, or forbidden-pattern invariant | A deterministic mechanical guard over the committed bytes | Nothing about whether the guarded behaviour is correct |
| Honesty (output) | An explicit unavailable or refused state, asserted by a test on the command's exit status and message | Nothing about the accuracy of the data the command accepted |

A security, privacy, or honesty invariant needs a named anti-regression test in the same change.

A test that reads a file as text follows three rules. Behaviour is tested by running the command or hook, never
by reading source. A rule about the source itself reads it through a real parser where one is installed, never through a
hand-written pattern. A test over a document or an agent instruction pins mechanical facts only: a hash,
identical copies, an exact set, an exact command or setting, a path that exists, or a value another file must
match. It never pins wording or step order, which prove that a sentence exists and not that anyone follows it.
The one exception is a trust-boundary disclosure: a sentence saying what is published or shared, what installing,
trusting or running the workflow, or a cloud session, can reach or do or leaves unverified, how a secret is kept, or
which account setting cannot be undone. Its exact wording is the promise made to the user, so its named anti-regression
test keeps pinning it. A consent, confirmation or disclosure prompt at each use of a configured tool or subscription is
no such promise, and no test pins its wording. A confirmation that guards a distinct trust boundary, such as the owner's
word that every cloud session has stopped before its claim is released, is one, and its wording stays pinned.

### Captured runtime records

`CAPTURED_RECORDS` in `scripts/lib/coordinator-fixtures.mjs` holds Herdr terminal records captured from real runs, each
stamped with the Herdr version, runtime and runtime version it came from, with its `hc ls` row where that was captured.
It holds Codex 0.177.4 records on Herdr 0.1.23, working, idle and done, each with no foreground as Herdr printed it, and
Claude Code 2.1.328 records on Herdr 0.1.21, done and blocked at a question menu. The root-update table in
`scripts/lib/coordinator.test.mjs` runs on every Codex entry and the sweep table in
`scripts/lib/coordinator-sweep-codex.test.mjs` on every entry; an entry whose runtime and status a table holds no expected
outcome for fails it. The Antigravity Coordinator's record is not captured, so its classification is tested on a record
the tests build.

`CAPTURED_HOOK_RECORDS` holds checkout witness records that Claude Code 2.1.347 and Codex 0.177.4 runs wrote through
Fabraik's hooks and a version 2 Codex binding a Codex 0.177.4 run wrote, each stamped with the runtime version read from
the version field of that run's own session log and assigned to the sweep table row that reads it; a record with no
assigned row fails the table. The table writes each through `capturedShape`, which keeps the record's own schema version
and runtime, takes every other value from the fixture, and fails when the captured keys and the fixture's differ. The
Codex question record holds no session id, so no real one is stamped with its runtime version, and the place-count tests
run on a question record the test builds.

A record is sanitized before any of it is staged. Schema field names are kept; data used as an object key, such as a
terminal address keying a map or a question id keying answers, is an identifier and is replaced like any other. Every
free-text value, identifier and capture time, such as a name, title, message, path, prompt, session, thread or terminal
id, process id, creation or status time, run start, repository name or id, inode identity, commit or label value, is
replaced with a fixture value: one captured value gets one fixture value wherever it repeats, distinct values stay
distinct, and nulls and the order of times are kept. Every key, missing field, status, flag value and program name is
kept. To add a runtime version's records, capture `hc get <address> --json` and the terminal's `hc ls --json` row from
a real run of that version, or copy a hook record from its store and read only the version field of the session log
its session id names, sanitize it, append it with its stamp and, for a hook record, a table row that holds no hook
record of its kind, add an expected outcome for any runtime and status a table lacks, and record the shared copies and
manifest as for any shared file.

### Installed hooks under a job terminal

The two `495 ANTI-REGRESSION` tests in `scripts/lib/workflow-contract.test.mjs` run the commands that `.codex/hooks.json`
and `.claude/settings.json` register, through a shell, on the real hook files and with the environment a Home job's
terminal passes down. They run in the ordinary script suite. For Codex they cover the git guard and the builder handoff
check: the job's read and its dispatched builder's read and commit are admitted, and the job's commit in the Home checkout
and the builder's push are refused. For Claude Code they cover the git guard and the test output filter: the job's read is
admitted, and its commit in the Home checkout and its push to another branch are refused. A hook that crashes, times out
or prints anything unexpected fails the test with its raw output.

They do not start Codex or Claude Code, so they do not prove that a runtime loads its settings, matches a tool name or
obeys an exit code as the test does. Herdr, GitHub and the Codex process are stand-ins, and only the environment names a
job launch sets are present. They run on Linux only. The owner menu, the dispatch recorder, the Stop gate and Claude
Code's builder handoff check are outside them.

## 3. Evidence classes stay distinct

Functional green never substitutes for structural, lint, generated-artifact, documentation, accessibility,
privacy, security, or honesty evidence. These are separate classes of claim with separate observers. Each
change applies the classes its claims actually touch, and no more.

## Construction modes

Each coherent verifiable claim receives exactly one mode. A single claim is first-class when no useful split
exists; do not manufacture another claim to satisfy a quota. Subject matter sets the minimum mode; change shape
cannot lower that floor. File and test counts are advisory signals, not quotas. If acceptance is unresolved or
there is no meaningful observer, stop and resolve the uncertainty or name an explicit alternative.

Fabraik's local subject floor requires `strict-tdd` for changes to executable trust-perimeter, security, privacy
or honesty invariants. The absent-baseline alternative never lowers that floor: a claim on it stays `strict-tdd`, as
"When no runnable baseline exists" says. Text-only instruction meaning retains its semantic-review route below.

| Mode | Admission and obligation |
|---|---|
| `strict-tdd` | Require meaningful logged failure before implementation for a reproducible defect, or a consequential executable rule whose missing safeguard is observable on the runnable existing system, including privacy, permissions, payments, integrity and destructive transitions. Applicable trust-perimeter, security, privacy and honesty subject floors still apply. Use an independent oracle and the same evidence returning green after the change. The staged dispatch in `resume` validates red before implementation begins; its chronology audit settles a slip in that record, settles implementation built before its red on an executed mutation of that code, and asks the owner only to accept such implementation when no mutation can be made, its discrimination proof still owed under this strategy. |
| `evidence-required` | Default for ordinary new or changed observable behaviour or policy when no higher subject floor applies and every new test is labelled `existing behaviour`, or the claim adds none. Construction order may vary, including a voluntary red-first sequence. New or strengthened evidence and the selected discrimination proof remain required at convergence. The no-baseline alternative below requires its acceptance examples before implementation. |
| `preservation` | Admit only for unchanged behaviour already present at the job base with adequate existing evidence and an unchanged protected contract, including relevant assertions and policy outcomes. Use declared regression, identity, lint, link, generation or structural evidence without a new test or mutation ceremony. Needed extra coverage is a separate `evidence-required` claim completed before the refactor; implementation introduced earlier in the same job never becomes base behaviour. |

Each new test in a plan's claim record carries the `new behaviour` or `existing behaviour` label the `tdd` skill
defines, with the construction mode and route that label sets.

Difficulty, environment cost and model reputation cannot lower the evidence bar. Trivial changes need only the
proportionate evidence their actual claim requires, not a universal testing ceremony.

Meaningful red observes the claimed defect or missing safeguard through the existing public interface. Unrelated
harness, setup or test-collection errors, including collection-time references to not-yet-created implementation
modules or exported symbols, and permissive scaffolding created to manufacture red do not qualify. A genuine
production import defect at an existing public interface can qualify when an independently grounded assertion
observes the promised symptom; a collection failure by itself is not that behavioural observation.

### When no runnable baseline exists

A genuinely absent runnable baseline cannot supply meaningful red. Before implementation, fix acceptance examples
and their independently sourced expectations, and justify a named sufficient alternative in the plan: its observer,
bounded implementation increments and discrimination proof. For an `evidence-required` claim that is the whole
route. A `strict-tdd` claim whose test can only fail because its code does not exist yet takes the declared-failure route
in the `tdd` skill's "Test labels", whose admission conditions match this section's. Preserve every other stricter local requirement.
Review alone cannot prove important executable behaviour. An unavailable observer stops work unless a named
sufficient alternative applies; difficulty running an existing system does not establish an absent baseline.

A text-only claim, a documentation or agent-instruction change, has no executable observer for its meaning. One
that changes what a reader or agent must do is `evidence-required`: `npm run lint:docs` is its mechanical check,
and the fresh review of the final tree is the named alternative to the executed mutation. One that only rewords or
moves text is `preservation`, and `npm run lint:docs` staying green is its protected contract.

### Discrimination proof

The `tdd` skill's "Discrimination proof" and "Receipts" sections own the shared rules: when pre-fix red discharges a
mutation, the executed wrong-behaviour check, the protected-invariant mutation, the claim record, the receipt fields,
the mutation-proof comparison and the `npx` rule for package binaries. Fabraik adds the local rules below.

Within one claim, a list of inputs the code handles the same way stays one behaviour, as section 1 says, and takes
one mutation. A spelling an accident-catcher does not read, which the first standing security guarantee in
`AGENTS.md` calls a known limit, is no protected invariant and takes no such mutation.

A narrow fix may rest on a throwaway check. The `tdd` skill's "Throwaway proof" owns its admission rule, its failing and
passing receipts and its removal. The subject floor above and every protected invariant keep their permanent tests.

Independent break-and-restore proofs by the `tester` seat are required only where a claim changes a protected invariant:
one the subject floor above names, or one on a surface the `security review`, `sign-off` or `hard to undo` row of the
Surfaces table in `AGENTS.md` names. A claim whose test's discrimination is genuinely in doubt takes one as well. A
tester run is evidence beside the orchestrator's own and discharges no mutation the `tdd` skill requires; a protected
invariant keeps its adversarial convergence mutation. Any other bug fix or feature takes no tester run: its
red-before-green, the same focused test failing for the claimed reason before the change and passing after it, and the
fresh review of the final tree are its discrimination proof, and without qualifying red the `tdd` skill's executed
wrong-behaviour check applies. A repair to a test or its oracle never weakens an assertion that protects a protected
invariant.

The architect fixes the observer, independent expectations and acceptance examples before implementation, then
proposes the mode per claim; the orchestrator validates the proposal and applies the subject floor.
The builder follows the handed-off mode and cannot reinterpret or downgrade it. The reviewer independently derives the
claims and classifications from the issue and final diff before reading the recorded selection. Only a mode below the
subject floor or below the mode its tests' labels set, a claim the selection leaves out, or evidence short of what its
mode requires is a finding; any other difference is none. The orchestrator resolves it with a new selection and fresh
evidence, checked by a scoped repair pass that counts against the **Repair stop** in `resume`'s repair stop reference;
reaching that stop never waives the evidence the mode requires.

## 5. Economics

An expensive test or piece of machinery declares the distinct risk it covers and its recurring cost under the Test
economics standard in [CODING-STANDARDS.md](CODING-STANDARDS.md), cited rather than copied; which tool a change uses,
and the freedom to delete an obsolete one, is "Publication and machinery" in `AGENTS.md` and is not restated here.
Performance budgets stay advisory and labelled with the environment they were measured on.

## 6. Which suites run where

Locally, a slice's routine checks are the green-slice checks the `tdd` skill defines, which here are: before its
commit, its focused tests, every test file that it edits or that imports or names a file it
changes, other than the two contract tests below where it changes a manifest-listed file or a skill file, and
`npm run lint`; after its commit and before the next slice, `scripts/lib/repo-invariants.test.mjs` and
`scripts/lib/workflow-contract.test.mjs` whenever it changes a manifest-listed file or a skill file. The applicable
integrated evidence runs once at convergence, on the clean committed review head before review: `npm run lint` and
`npm run test:scripts`. Spell the suite exactly so, never `npm test`: the package alias runs the same tests, but its
receipt does not match the `npm run test:scripts` vector, so the suite stays owed and runs a second time.
On lane route `release-notes`, where the convergence block exempts the suite, the integrated evidence is instead
`npm run lint:docs` and the trial build the paragraph after that block defines; each reruns on every new review head, the
trial build because its command names the head.
Documentation changes also run the stable `npm run lint:docs` command. Supply the applicable commands to
`node scripts/job-evidence.mjs --checks-only` as exact vectors under the [receipt reuse rule](../src/.agents/skills/resume/references/deliver.md#receipt-reuse).
In this repository `scripts/run-log.mjs` and `scripts/job-evidence.mjs` are the Home installation's copies, run from the job worktree as [Job under a home](../src/.agents/skills/resume/references/home-job.md) says. The shared `node scripts/job-evidence.mjs` command defines pull request Evidence formatting. Use the [publication instructions](../src/.agents/skills/resume/references/deliver.md#evidence-for-publication).
For a documentation job on the pull request route, the vectors are:

```sh title="Terminal"
node scripts/job-evidence.mjs --checks-only --check '{"argv":["npm","run","lint"]}' --check '{"argv":["npm","run","test:scripts"]}' --check '{"argv":["npm","run","lint:docs"]}'
```

For a release-notes change the block exempts, the vectors are:

```sh title="Terminal"
node scripts/job-evidence.mjs --checks-only --check '{"argv":["npm","run","lint:docs"]}' --check '{"argv":["node","scripts/release-asset.mjs","<tag>","--revision","<head>","--out","<folder>/fabraik-release.json"]}'
```

Run each owed command through `node scripts/run-log.mjs <label> -- <command> <args>` and reassess. A passing
read confirms usable receipts for the selected commands and no unresolved current-state failures in the log.
A passing command receipt records the executed command's exit code and starting Git state. Review, hosted
checks and Run-before-merge checks retain their own evidence and timing.

[Local suite worker limit](#local-suite-worker-limit) owns how many test files run at once and the
`FABRAIK_TEST_CONCURRENCY` override. Changes to the
installer, manifest-listed shared files, Git-hook wiring or installed-proof fixtures run focused installed evidence
locally before the first review: the narrowest existing observer of what they change. Installed bytes of a shared
file are the claim of the contract tests, `scripts/lib/repo-invariants.test.mjs` and
`scripts/lib/workflow-contract.test.mjs`, and need no installed run. Git-hook wiring takes
`installed Git hooks permit and refuse real commits and local pushes` in `scripts/integration/init-hooks.test.mjs`.
An install or update behaviour no unit test observes takes the one named test of `scripts/integration/` that
drives it, run as
`node scripts/run-log.mjs --exact-test "<title>" <label> -- node --test scripts/integration/<file>.test.mjs` on the
clean committed head. A repair head reruns it only where the repair changes what it drives. A card that asks for a
local installed check takes that one named test; only a card that asks for the full installed suite runs
`npm run test:installed` locally, once, on the first review head. The required `test` check runs the installed
matrix the paragraphs below describe, with the exceptions they name. The required matrix
supplies the configured per-platform installed proof; a pull request based on `main` and wholly on the Windows skip list
gets none for Windows, and a change `reach` reports `suites=inert` gets none at all, and a change `reach` reports `suites=notes`, made only of stable release notes `docs/releases/v<major>.<minor>.<patch>.md`, gets none either; on it `docs_check` also runs the release builder on each note added or edited since the engine's comparison base, excusing only a note the builder refuses as the older prose format, as item 1 of the [release-notes refusal list](INSTALL-RELEASE-REFERENCE.md#release-notes-template) defines it, at that base and at the tested commit alike. Continuous integration (CI) runs on
a pull request only once it is no longer a draft. Its `reach` job classifies the base-to-head change set by path: a
change to the hook directories and settings, the handoff templates, `scripts/lib/`, `scripts/gates/`,
`scripts/run-log.mjs`, `scripts/child-dispatch-archive.mjs`, `.gitattributes`, or the workflow itself, each also under
`src/`, runs the Windows hook step. A hook test that reads a repository path outside that pattern extends the pattern. `reach` also skips Windows
when the base is `main` and every changed path is on the skip list in its `Classify the base-to-head change set` step
(documents and runner files that cannot affect hooks, installing or Windows); any other base, because changing a pull
request's base starts no new run, any other path, an empty list or a classifier error keeps Windows on, and neither a
hook-surface path nor a PowerShell file is ever on the list. Lint and the script suite are unconditional unless `reach`
reports `suites=inert` or `suites=notes`. The quality shards wait for `reach`, so on a single Linux runner `reach` never queues behind
them. Every shard job and `docs_check` composes the installed layout from `src/` with
`node scripts/gates/candidate.mjs here`, then checks that tree: lint, the site check and the document check through their
`tree:` commands, the suites through `node --test` on the selections `package.json` names. The composer's own tests run on the first quality shard only, before it composes. Lint and the site steps run on the first quality shard
only. That shard skips the site package install and `tree:lint:site`, and says so in a notice, only when `reach` reports
`site=false`. `reach` reports it only when the base is `main` and its comparison of that base with the merge result finds
no change to `docs-site/`, `src/docs-site/`, `tsconfig.json`,
`tsconfig.site.json`, `package.json`, `package-lock.json`, `npm-shrinkwrap.json`, `.npmrc` or the workflow itself; a
site comparison that fails after the rest of the classification succeeded reports `site=true`.

`reach` also reports `suites`, once its classification step has accepted the event: a merge group with an invalid base
or a checkout that is not its head fails `reach`, and so `test`, before any `suites` decision. On a ready pull request
or merge group targeting `main`, it then pins the fetched `main` commit, unpacks `src/scripts/lane.mjs` and `src/scripts/lib/`
from that commit with `git archive`, outside the checkout. Where the first parent of the tested commit, the commit every
job checks out, is not that pinned commit, it runs no engine and reports `suites=full` with the notice `main moved after the
tested merge was built`; a merge group stacked on an earlier group not yet on `main` is such a commit. There it also writes `notes_base`, the merge-base of that `main` commit and the tested commit, so `docs_check` runs beside the shards, trial builds of each added or edited `docs/releases/v*.md` included; a merge-base it cannot read fails `reach`. Otherwise it runs that
engine's `verdict --json` from the pinned commit to the tested commit; the engine reads its lane policy from the pinned commit
and starts its whole-change comparison at its merge-base with the tested commit, which is then the pinned commit itself. The
classifier and its lane policy therefore come from `main`. It reports `suites=inert`, with a notice, only for a verdict holding exactly its
six keys and route `inert`, lane `document`, inert kinds and a policy digest, bound to that `main` commit and the tested
commit. It reports `suites=notes`, with a notice, only for such a verdict with route `release-notes` and every kind prose where every path over the engine's own commit range is exactly a stable release note, `docs/releases/v<major>.<minor>.<patch>.md`, and it then also writes that range's base as `notes_base`. Any other base, a missing `main` or engine, a checkout that is not the tested commit, a failed run or any other
verdict reports `suites=full`, also with a notice; a branch whose merge brings in a non-inert change from `main` is
judged with it. On `suites=inert` and `suites=notes` every shard job is skipped and the `docs_check` job installs the production packages
with lifecycle scripts off and runs `tree:lint:docs` in the composed tree, and on `suites=notes` the release-note trial builds this document's suites paragraph above names; the required `test` check then passes only when `reach` and
`docs_check` succeeded and all ten shard jobs were skipped, and fails otherwise. Limit: GitHub runs a `pull_request`
or `merge_group` workflow from the candidate's own commit, so a candidate that edits a workflow file runs its own copy.
On the reviewed route such an edit, which the lane engine holds at the sign-off lane, still requires the full suites,
sign-off and security review; review enforces that, not the workflow. Closing that route needs a ruleset-pinned required
workflow, which this repository does not use. The workflow sets `cache-mode: none`, so no job restores or saves an
Actions cache, because measured restores saved less than uploads cost. On `suites=full`, the required `test` check
passes only when reach classification and all ten shard jobs succeeded: `quality_shard_1`, `quality_shard_2` and `quality_shard_3`,
`installed_linux_shard_1`, `installed_linux_shard_2` and `installed_linux_shard_3`, `installed_macos_shard_1` and `installed_macos_shard_2`, and
`installed_windows_shard_1` and `installed_windows_shard_2`. Where `reach` wrote `notes_base`, `docs_check` must have succeeded too. The Windows pair may instead be skipped, only on a pull
request and only with `reach` saying Windows was not reached, which the check reports in a notice; a merge group on
`suites=full` always runs Windows, and the check refuses a skipped Windows pair there. On `suites=full` every shard job
is required, and completeness comes from one job per shard: the gate reads each shard's own result, so a failed,
cancelled or skipped shard fails `test` however its siblings ended. The shards of a lane together partition the
unchanged `package.json` selection (`test:scripts` for quality, `test:installed` for the installed lanes). The quality,
macOS and Windows lanes use Node's native `--test-shard`, which assigns whole test files to a shard by their place in
sorted order, so the shards need not hold equal numbers of files. The Linux installed lane names its files instead, as
[Linux installed shards](#linux-installed-shards) says.
The Windows hook step runs, on the second Windows shard, exactly when the change reaches the hooks, so a failing
hook step fails that shard; the hook test files the `existing-manual` profile receives run in its installed suite
instead, as described below. The quality shards and the installed shards on Linux, macOS and Windows use Node.js
26.15.1; each installed shard runs its share of the `test:installed` selection, and between them the shards of a platform
run all five samples. All five samples per platform retain fresh init and installation acceptance; full child suites run
in the selected profiles and the separate real Git-hook observer. The [installation
matrix](INSTALL.md#installation-matrix-and-evidence) names the samples, configured platform coverage and proof limits;
source-specific run diagnostics and receipts establish observed results. Each shard's log carries a `per-file duration:
<ms> ms <path>` line for each test file the shard ran, slowest first, printed at the end of the run by
`scripts/lib/test-file-timings.mjs`. A file the reporter identified from Node's events but for which it saw no
whole-file completion prints `per-file duration unavailable: <path>`, never a blank. The reporter covers only the files
it can identify from those events and never changes the exit status. A lane's slowest shard cannot finish faster than
its slowest file, because a file is never split across shards, so each installed sample runs in a test file of its own.
[Runner route labels](#runner-route-labels) says which runner each job uses. For
the `resume` skill's deliver step, the required `test` check on `suites=full` therefore covers `npm run lint`, `npm run
test:scripts` and `npm run test:installed` across their shards, and `npm run lint:site` unless `reach` reports
`site=false`, each in the composed tree; on `suites=inert` it covers `npm run lint:docs` alone, on `suites=notes` it covers `npm run lint:docs` and the trial builds, and on `suites=full` a workflow job runs `npm run lint:docs` only where `reach` wrote `notes_base`, so it reruns locally on a new head.

Before a push leaves the machine, the pre-push hook runs the gates its header names, and the push step of the `resume` skill's [deliver reference](../src/.agents/skills/resume/references/deliver.md) owns its lint receipt reuse. A push whose every ref goes to `main`, and which the gate on the remote's `main` admits and marks as a setting-only seat change, commit by commit and as a whole, skips lint as the hook's header says: the lane engine runs the agent check and the seat policy on each changed seat and requires the pushed manifest to record the seat's new bytes, and requires each changed seat to keep every setting it carried, each once in its plain form. On the `resume` skill's direct route, after a final rebase that moved the head, with `git config core.hooksPath` printing `.githooks` and `test -x .githooks/pre-push` exiting 0 just before the squash, the hook's run is the delivery's run of `npm run lint`. The session leaves it to the hook, and the commit message carries the line `Pushed checks: npm run lint (pre-push hook on the pushed commit)` in place of its receipt. The session runs `npm run test:scripts` through run-log itself. Where the push output does not show the hook running lint, that line is unproven: the session at once runs lint through run-log on the pushed commit, names the gap in its report and keeps the job's logs, and closeout treats the record as unverified. A change touching a seat file keeps lint on the receipt path, because the gate may mark its squash setting-only so that the hook runs none. A documentation change still settles `npm run lint:docs`, which no hook runs. The convergence checks below are otherwise unchanged.

Receipt reuse at push, its `scope=root` qualification and its fallbacks are the deliver reference's. The bounded trust limit of writable local receipts is loosening L6 in `.agents/GUARD-LOOSENINGS.md`.

Construction keeps the green-slice checks above. When Stop requires lint, it reuses a successful root-execution lint receipt only for the same head and exact current working-tree fingerprint; otherwise its existing lint checks and fallback apply. Its product gate still runs. Convergence runs once on the clean review head. Required GitHub and native checks gate the protected-branch merge route; they do not cover every draft or tag push.

A commit added on top of one whose checks passed reruns a convergence check where this table names it for the commit,
or where the investigation of a path the table does not cover finds it affected; the `resume` skill's Receipt reuse
rule under "8. Deliver" owns how a receipt is carried.

| Convergence check | What reruns it |
|---|---|
| `npm run lint` | A path under `scripts/`, `.claude/hooks/`, `.codex/hooks/`, `docs-site/` or `.agents/herdr/`, or under `src/` followed by one of them; a shell script, PowerShell script or GitHub workflow file anywhere in the tree, or actionlint's configuration file `actionlint.yaml` or `actionlint.yml` in `.github/`; an ESLint configuration file at the repository root (`eslint.config.js`, `eslint.config.mjs`, `eslint.config.cjs`, `eslint.config.ts`, `eslint.config.mts` or `eslint.config.cts`); `tsconfig.json` at the repository root; or `package.json`, `package-lock.json` or `.npmrc` |
| `npm run test:scripts` | Any path, and any new head even when no path changed: the suite reads the tracked tree as a whole and queries git about the repository itself; on lane route `release-notes` a change made only of Markdown notes owes it not, as the paragraph after the block says; on the pull request route a later reviewed head may instead carry the job's earlier run as the `Pull request carry` block says |
| `npm run lint:docs`, in a job that changes documentation | Any path: it resolves every cited path and link against the whole tracked tree |

For `node scripts/job-evidence.mjs --pre-review`, the block below lists the paths that owe each check: a path matching `owedWhen` owes it, one matching only `notOwedWhen` does not, a path matching neither owes it until investigated wherever the entry lists `notOwedWhen`, and `"always"` owes it on every head.

```json title="Convergence paths"
[
  {
    "argv": ["npm", "run", "lint"],
    "owedWhen": {
      "prefixes": ["scripts/", ".claude/hooks/", ".codex/hooks/", "docs-site/", ".agents/herdr/", ".githooks/", "src/.githooks/", "src/scripts/", "src/.claude/hooks/", "src/.codex/hooks/", "src/docs-site/", "src/.agents/herdr/", ".github/workflows/", "src/.github/workflows/"],
      "suffixes": [".sh", ".ps1", ".psm1", ".psd1"],
      "paths": [".github/actionlint.yaml", ".github/actionlint.yml", "eslint.config.js", "eslint.config.mjs", "eslint.config.cjs", "eslint.config.ts", "eslint.config.mts", "eslint.config.cts", "tsconfig.json", "package.json", "package-lock.json", ".npmrc"]
    },
    "notOwedWhen": {
      "prefixes": [".codex/agents/", "src/.codex/agents/"],
      "suffixes": [".md"]
    }
  },
  {
    "argv": ["npm", "run", "test:scripts"],
    "owedWhen": "always",
    "inert": {"prefixes": ["docs/releases/"]},
    "releaseNotesExempt": {"suffixes": [".md"]}
  },
  {
    "argv": ["npm", "run", "lint:docs"],
    "owedWhen": {
      "prefixes": ["docs/", "docs-site/", "src/docs-site/", ".codex/agents/", "src/.codex/agents/"],
      "suffixes": [".md"]
    },
    "inert": true
  }
]
```

Where `job-evidence` computes the lane route `inert`, only the entries whose `"inert"` key matches the change are
owed, read from this file on the fetched `main`: `true` matches any change, and an object matches as `owedWhen`
does.

On route `release-notes` an entry whose `"releaseNotesExempt"` matcher matches every changed path is not owed, read from the fetched `main` as well. The exemption holds only where every changed path is exactly a stable release note, `docs/releases/v<major>.<minor>.<patch>.md`, in that case, with no subfolder and no prerelease suffix; any other path leaves `npm run test:scripts` owed, and the session passes it to `--checks-only` with the vectors above. Such a change also owes, for each note it adds or edits that is present at the review head, one trial build: `node scripts/run-log.mjs release-trial -- node scripts/release-asset.mjs <tag> --revision <head> --out <folder>/fabraik-release.json`, where `<tag>` is the note's file name without `.md`, `<head>` the full commit id of the clean review head and `<folder>` a new temporary folder outside the checkout. It passes as step 2 of [Prepare and draft](INSTALL-RELEASE-REFERENCE.md#prepare-and-draft) says. A deleted note owes none. An edited note owes none only where its copies at the job's merge base and at the review head are both in the older prose format, as item 1 of the [release-notes refusal list](INSTALL-RELEASE-REFERENCE.md#release-notes-template) defines it. The session confirms that by reading both copies before it issues any trial vector, records which in the worklog, and leaves that note's vector out. The block cannot name the trial build, because its tag and commit change, so `--pre-review` does not report it; the pull request body quotes its receipt, and the hosted `docs_check` runs the same build for the shortcut.

```json title="Pull request carry"
[
  {
    "argv": ["npm", "run", "test:scripts"],
    "requires": [
      {"argv": ["npm", "run", "lint"]},
      {"argv": ["npm", "run", "lint:docs"]},
      {
        "argv": ["node", "--test", "scripts/lib/repo-invariants.test.mjs", "scripts/lib/workflow-contract.test.mjs"],
        "when": {
          "prefixes": [".agents/skills/", ".claude/skills/", "src/.agents/skills/"],
          "paths": [".agents/factory-manifest.json", "AGENTS.md"]
        }
      }
    ],
    "voidedBy": {
      "prefixes": [".github/workflows/", "src/.github/workflows/", "scripts/gates/", "scripts/lib/lane/", "src/scripts/lib/lane/"],
      "paths": [
        "package.json", "package-lock.json", "npm-shrinkwrap.json", ".npmrc", ".gitattributes",
        "scripts/run-log.mjs", "src/scripts/run-log.mjs", "scripts/lib/run-folder.mjs", "src/scripts/lib/run-folder.mjs",
        "scripts/job-evidence.mjs", "src/scripts/job-evidence.mjs", "scripts/lib/job-evidence.mjs", "src/scripts/lib/job-evidence.mjs",
        "scripts/lib/review-pair.mjs", "src/scripts/lib/review-pair.mjs", "scripts/lib/run-receipt.mjs", "src/scripts/lib/run-receipt.mjs",
        "scripts/lib/test-file-timings.mjs", "scripts/lib/test-workers.mjs", "scripts/lib/factory-sync.mjs", "src/scripts/lib/factory-sync.mjs",
        "scripts/lib/runtimes.mjs", "src/scripts/lib/runtimes.mjs", "scripts/lib/posix-shell.mjs", "src/scripts/lib/posix-shell.mjs",
        "scripts/lib/seat-settings.mjs", "src/scripts/lib/seat-settings.mjs", "scripts/lib/check-agents.mjs", "src/scripts/lib/check-agents.mjs",
        "scripts/lib/factory-commit.mjs", "scripts/lane.mjs", "src/scripts/lane.mjs",
        "scripts/lib/home-project.mjs", "src/scripts/lib/home-project.mjs", "scripts/lib/light-shadow.mjs", "src/scripts/lib/light-shadow.mjs",
        "scripts/lib/merge-evidence.mjs", "src/scripts/lib/merge-evidence.mjs", "scripts/lib/review-pair-native.mjs", "src/scripts/lib/review-pair-native.mjs",
        "scripts/lib/review-result.mjs", "src/scripts/lib/review-result.mjs", "scripts/review-pair.mjs", "src/scripts/review-pair.mjs"
      ]
    }
  }
]
```

The `Pull request carry` block lets `job-evidence` carry a check's latest receipt from an earlier head, read from this
file on the fetched `main` only. A strategy path on `main` that is not a readable file is invalid input. In `--pre-review`,
on every route but `inert` and `release-notes`, a check it names is owed on every head whatever the job's own
convergence block says, and `--pending` cannot defer it. In `--checks-only`, `--render` and `--render-evidence`, on lane
route `code`, `light-code` or `sign-off`, the reader adds it to the checks supplied, `--no-checks` included. An exact
clean-head pass settles it as any other check. It carries only on those routes, only on a clean tree, only through the
plain vector with no carry record, and only a clean passing root receipt on an ancestor of the current head that
descends from the job's merge base with the fetched `main` and on which the review runner recorded a seat launch; after
a rebase, under a carry record or after a review run by hand the check runs again. It carries only where no `voidedBy`
path changed since that head, where `.agents/factory-manifest.json` lists the same entries apart from their
fingerprints, where no clean receipt of the check on the current head failed, and where each applicable `requires`
vector's latest clean root receipt on the current head passed. The session lists the affected focused tests it ran under
the optional `focused` key of the evidence file it passes with `--evidence`, in every mode, each copied as the argument
vector its run-log receipt records; the latest clean root receipt of each on the current head must have passed, a change
touching any non-Markdown path lists at least one, and the reviewer judges the list. Any other case leaves the check
owed and names why, so a job's first review head runs `npm run test:scripts` itself. The block leaves the `inert` and
`releaseNotesExempt` rules above in force with their exact conditions: the direct route and routes `inert` and
`release-notes` never carry, and a check those rules still owe there runs on every head.

No path is ruled out for the script or documentation checks. `test:installed` constructs seven fresh installations
per platform: five sample installs, a second `empty` install that the `existing-manual` test contaminates for its
isolation proof, and a separate Git-hook install with dependencies. It also upgrades four
installations from synthetic predecessors, as [the install evidence](INSTALL-EVIDENCE.md#release-upgrades-from-real-tags)
describes. Real release and adopter replay is separate operator evidence. Linux runs all five dependency-free generated npm suites and two upgraded suites, and macOS runs the `both-greptile`
suite only, naming each omission; the hook install runs no suite. The Herdr-enabled sample's full suite runs the "cap lock: " tests of
`scripts/lib/coordinator.test.mjs` on Linux and macOS and reports each one's result, and that of the Codex off-Linux bind
refusal, as a diagnostic; Windows, whose full suite uses a Herdr-off sample, runs the cap lock tests in the
`installed_windows_shard_2` step `Run the cap lock tests`. Windows runs one full
suite, the generated dependency-free npm command in `existing-manual`, and the dependency-installed `both-greptile`
hook install. On Windows that install runs the profile-dependent tests of
`workflow-contract.test.mjs` and `doc-lint-links.test.mjs` on their own, because the
`existing-manual` suite has run the rest of the set. The installed suite runs two outer test files
at a time, and so does the generated `test:scripts` command inside the Windows `existing-manual` suite. All five Windows samples retain fresh init, settings and manifest
witnesses and repeated-init refusal; the existing-manual sample runs the isolation proof against an empty installation it contaminates itself. All samples validate the
generated package command before any full-suite omission diagnostic. It adds no application-suite run.
For `npm run lint`, a changed Markdown file, a
`.codex/agents/` seat file, a file under `docs/`, `.github/` or `.agents/` outside `.agents/herdr/` that is not a shell script, PowerShell script, workflow file or actionlint's configuration file cannot affect it; a file under `src/` is an input exactly when the composed copy places it at a path the lint row names, as `src/scripts/` and `src/docs-site/` do; any other path the lint row does not name is not covered by this table and is settled by finding out, as the Receipt reuse rule says.
The other inputs of `npm run lint` show in no path: the installed packages, which an unchanged `package-lock.json`
shows unchanged, the pinned tool archives, which `scripts/static-checks.mjs` checks against their digests on every run, and the Node version, which holds for the life of a job; installing packages again or changing the
Node version after the receipt was written is a known invalidation and runs it again.

Inside a Claude Code job worktree, a focused run names its test file through a quoted pattern when the file's path
contains the letters `git`:
`node scripts/run-log.mjs --exact-test "<title>" <label> -- node --test "scripts/lib/unsafe-g*.test.mjs"`,
where `node --test` expands the pattern itself. Claude Code's worktree check can read those letters in the plain path
`scripts/lib/unsafe-git.test.mjs` and refuse the command as git it cannot verify; `CLAUDE.md` owns that rule. The
pattern matches the intended file and no other, and run-log checks the tests it selects as for any exact run. The
test-output hook runs that command as one plain command, so a focused run adds no pipe or redirect of its own.

On the selected native Windows runner, continuous integration runs the five installed samples and real Git-hook observer
through the two `installed_windows_shard_*` jobs, unless `reach` reports `suites=inert` or `suites=notes` or a pull request's base is
`main` and every changed path is on the skip list (a merge group on `suites=full` always runs them), plus, on the second
shard, the test files its `Run the hook tests` step lists when the change reaches the hooks. That second shard also runs
the static checks, the static-check tests, the cap lock tests, the short-name tests and the activation rollback test
after its share of the installed suite, so they never share a job with the whole installed suite. The hook step lists
only `child-dispatch-hook.test.mjs` and `lane-fabraik.test.mjs`, which the `existing-manual` profile does not receive.
The other Windows hook test files, `checkout-context`, `codex-hook-adapters`, `codex-hooks-windows`, `handoff-check`,
`posix-shell`, `precommit`, `prepush`, `run-log`, `settings-policy`, `test-output-filter`, `unsafe-git` and
`verify-green`, are delivered to that profile and run in its installed child suite, in whichever Windows shard runs that
sample, with the same capability skips as anywhere else on Windows; a failure before that suite starts fails the job
without their results. `scripts/lib/ci-gate.test.mjs` holds each of these files to exactly one of the two routes. Full
child-suite behaviour with a runtime absent, in the empty-repository sample, or with Greptile enabled without
dependencies is not exercised on Windows; Linux retains those contexts. A successful installed run covers only its
observed Windows version, account and actual symbolic-link capability. Every `installed_windows_shard_*` run reaches its
temporary files through an 8.3 short name; [Windows 8.3 short names](#windows-83-short-names) says how the job sets that
up and what the runner's volume must provide. A self-hosted Windows runner's account/capability results and
same-candidate comparison remain unverified until executed; source checks and another repository's results cannot
establish them. Full canonical script-suite runs and installed-suite runs under both accounts with and without
permission to create symbolic links remain manual checks; their evidence applies only to the exact head tested. Track
full canonical Windows coverage separately from the installed matrix. A test skips on `process.platform === 'win32'`,
naming its reason, only where Windows lacks the facility its claim is about, and the Linux run keeps every assertion:
the executable bit on disk (`verify-green` and `precommit`, the non-executable gate tests), and the file owner and mode
checks the child archive needs (`child-dispatch-hook`, the tests that need the archive, which skip wherever
`process.getuid` is absent). A skip never stands in for a script defect: where a checkout's `core.fileMode` is false,
the update records the executable bit through git's index. The PowerShell cases in `scripts/lib/static-checks.test.mjs`
run only on Windows, the one place PSScriptAnalyzer runs, so `installed_windows_shard_2` runs that file and the static
checks on every run, and `installed_macos_shard_1` runs the static checks.

### Linux installed shards

Each Linux installed job lists its test files in `INSTALLED_FILES` in `.github/workflows/tests.yml`. Each slow file runs
alone in its shard, and `installed_linux_shard_3` runs every other file. A slow file runs alone because `node --test`
starts named files in sorted order, whatever order the command gives, so beside other files it could start late and end
near the job's limit. The `ANTI-REGRESSION` test in `scripts/lib/ci-gate.test.mjs` that names these shards fails when a
file in `scripts/integration/` is missing from the lists, listed twice or listed under an old name, or when a file in
its `SLOW_INSTALLED_FILES` shares a shard. Node itself does not report a listed file that no longer exists while another
listed file does.

- Add a new or renamed file to `installed_linux_shard_3`; a renamed slow file keeps its own shard, and its name changes
  in `SLOW_INSTALLED_FILES` too. Its name uses only letters, digits, dots, hyphens and underscores, because Node reads a
  listed name as a glob pattern and could skip the file without an error; the same test refuses any other name.
- The test cannot know how long a file takes. Read the job's duration and its `per-file duration` lines in the ready
  pull request's run. Where `installed_linux_shard_3` takes more than 900 seconds, three quarters of its limit, move its
  slowest file to a new Linux shard and add it to `SLOW_INSTALLED_FILES`. A new shard also joins the `test` job's `needs`,
  environment and both conditions, and the shard lists and counts that test file pins.
- Where a shard that runs one file takes more than 900 seconds, split or trim that file, as the Test economics standard
  in [CODING-STANDARDS.md](CODING-STANDARDS.md) says.

### Local suite worker limit

`npm run test:scripts` and `npm run test:installed` run through `scripts/gates/candidate.mjs`, which limits how many
test files run at once.

| Suite | Test files at once |
|---|---|
| Script suite | A quarter of the logical processors, rounded down, never below 2 or above 6 |
| Installed suite | Half the script suite's number, rounded down, never below 2; the `test:scripts` command it generates runs 2 |

Set `FABRAIK_TEST_CONCURRENCY` to a whole number from 2 to 32 to replace the script suite's number; the installed suite
still takes half. Any other value, an empty one included, is refused before a test runs. The runner prints the number
it chose. The limit counts test files in one command. It does not cap processor use, and two commands running together
each take their own number.

### Windows 8.3 short names

Every `installed_windows_shard_*` job, and the release candidate workflow, needs a temporary folder on a volume that
creates 8.3 short names, the short aliases Windows can give long file names. Before any test, the job creates a
long-named folder, points `TEMP` and `TMP` at its short path, and fails if the folder received no short name.
`FABRAIK_REQUIRE_8DOT3=1` makes the short-name test fail where it would otherwise skip.

On a self-hosted runner, check the volume with `fsutil 8dot3name query <volume>`. Where the registry setting is 2, which
means each volume decides, `fsutil 8dot3name set <volume> 0` turns creation on for that volume. Setting 1 turns it off
for every volume, so change that machine-wide setting only with its owner's agreement. Only folders created afterwards
receive a short name.

### Runner route labels

The tests workflow reads these repository variables only for a pull request whose head and base are both the private
repository named in `.github/workflows/tests.yml`. Every other run uses the GitHub-hosted runner and ignores them.

| Variable | Unset, empty or `hosted` | Self-hosted value | Labels the runner must carry |
|---|---|---|---|
| `LINUX_TEST_RUNNER` | `ubuntu-latest` | `laptop` | `self-hosted`, `Linux`, `X64`, `fabraik-laptop-linux` |
| `WINDOWS_TEST_RUNNER` | `windows-latest` | `laptop` | `self-hosted`, `Windows`, `X64`, `fabraik-laptop-windows` |
| `MACOS_TEST_RUNNER` | `macos-latest` | `mac` | `self-hosted`, `macOS`, `ARM64`, `fabraik-mac-macos` |

Any other value fails the `reach` job. Capitalization matters for the Windows and macOS values and not for the Linux
one. A selected runner that is offline cannot supply a passing required check.

### macOS installed coverage

The macOS installed lane runs one full child suite, `both-greptile`, in whichever of its two shards runs that sample, because that profile installs a superset of
every omitted profile's test files and no installed test runs only with a runtime absent, Herdr off, Greptile off or a
non-GitHub tracker. Each omitted profile keeps its acceptance checks and emits `full child suite omitted on macOS`.

| Omitted macOS repetition | What it uniquely observed | Surviving observer |
|---|---|---|
| Any of the six | darwin branches: `closeout-cleanup.test.mjs`, `workflow-contract.test.mjs`, `codex-hooks-windows.test.mjs`, `run-folder.test.mjs` | none lost; macOS `both-greptile` installs them and runs them under the same skip conditions |
| Any of the six | Guarantee 1 guard and hook tests (`unsafe-git`, `prepush`, `precommit`, `settings-policy`, `verify-green`, `check-agents`, `handoff-check`, `test-output-filter`, `codex-hook-adapters`, `posix-shell`, `run-log`, `owner-menu`) | macOS `both-greptile` (both runtimes, Herdr on); Herdr-off sample routing cases run from their own fixtures in `owner-menu.test.mjs` |
| `claude-only`, `codex-only` | skip predicates and import resolution with a runtime absent | Linux full suites; macOS keeps repeated-init and manifest acceptance and the shared-path scan (all platforms) |
| `empty` | docs site `local`, read by the shared-path scan in `workflow-contract.test.mjs` | Linux full suite; macOS keeps the local-site file and manifest checks, review-pair usage, stock-row retirement and isolation |
| `existing-manual` | full suite in a hostile checkout | Linux and Windows full suites; macOS keeps hostile lint, CRLF drift check and corrupt-settings refusal |
| `upgrade-oldest-off` | upgraded tree's suite (Herdr off, a file subset of `both-greptile`) | Linux full suites; macOS keeps every update, receipt, settings and drift-refusal acceptance |
| `upgrade-predecessor-home` | upgraded enrolled Home's suite with Herdr on, its captured-record sweep and `follow-main` tests required to pass | Linux full suite; macOS keeps every update, receipt, settings and drift-refusal acceptance |
| Honesty | silent omission | every omission emits `full child suite omitted on macOS`, pinned by `installed suite selection preserves required platform execution` in `scripts/lib/ci-gate.test.mjs` |
| Cap lock and 929 | cap lock needs Herdr; 929 needs Codex | unchanged, in macOS `both-greptile` |

Repository-specific choices are adopted from local measurement, not from external publication, and local evidence
wins on conflict.

## Generated files

A file listed here is rebuilt by its command and never edited by hand. The rebase carry in `resume`'s delivery
reference reads this table on the new base. The `.agents/factory-manifest.json` row is one condition of that carry; the
delivery reference's "Generated manifest overlap" owns the others, and the carry runs no command. The row's command
records changed sources for a commit. The checks that prove a rebased head's fingerprints are
`every manifest entry matches the file on disk` in `src/scripts/lib/workflow-contract.test.mjs`, which
`npm run test:scripts` runs, and, in the hosted `test` check on `suites=full`, that test again and
`scripts/gates/candidate.test.mjs`. Lane routes `inert` and `release-notes` can skip these checks, locally and hosted:
the lane engine admits there neither the manifest nor an installed path it lists, and `.agents/lane-policy.json` names
no place under `src/`, so the change leaves every fingerprint and source as its comparison base holds them.

| Generated file | Rebuild command |
|---|---|
| `.agents/factory-manifest.json` | stage the changed `src/` sources, then `node scripts/lib/factory-commit.mjs` |

## 7. What this authority does not do

It sets no coverage target and no test quota, imposes no universal red-green-refactor sequence, and adds no hard
wall-clock gate.
