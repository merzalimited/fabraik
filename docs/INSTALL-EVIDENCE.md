---
description: Install evidence is what Fabraik's own tests show about `init` on each platform, and the limits are what an install does not do or prove. They matter when you judge what a green install establishes and what still needs your own check.
---

# Install evidence and limits

Install evidence is what Fabraik's own tests show about `init` on each platform, and the limits are what an install
does not do or prove. They matter when you judge what a green install establishes and what still needs your own check.

The steps to install live in [Install the workflow](INSTALL-WORKFLOW.md); this page explains how far the evidence
behind them reaches.

## Installation matrix and evidence

The canonical [`tests` workflow](../.github/workflows/tests.yml) requires the installed suite, the `scripts/integration/*.test.mjs` selection, on each native host
in the following table, after composing the installed layout from `src/` with `scripts/gates/candidate.mjs here`, for every ready pull request, with two exceptions. It skips every installed job on a pull request
or merge group that `reach` reports `suites=inert` or `suites=notes`, as [Which suites run
where](TESTING-STRATEGY.md#6-which-suites-run-where) says, including its limit for a candidate that edits a workflow. It
also skips the Windows jobs on a pull request whose base is `main` and whose every changed path is on the skip list of
its `reach` job; any other merge group always requires Windows. Each platform runs in two shard jobs that together run
all five samples with Node.js 26.15.1. The workflow requires all fifteen combinations for any other pull request and for
every other merge group.

The table describes configured coverage, not results from a particular run. The declared Node.js 26.15.1 minimum and the
configured Node.js 26.15.1 version do not themselves establish successful execution. Observed results come from the
source-specific run diagnostics and continuous integration (CI) receipts.

| Sample | Runtime selection | Greptile | Herdr | Linux (selected native runner) | macOS (selected native runner) | Windows (selected native runner) |
|---|---|---|---|---|---|---|
| `empty` | Claude Code and Codex | Off | Off | Required | Required | Required |
| `existing-manual` | Claude Code and Codex | Off | Off | Required | Required | Required |
| `claude-only` | Claude Code | Off | Off | Required | Required | Required |
| `codex-only` | Codex | Off | Off | Required | Required | Required |
| `both-greptile` | Claude Code and Codex | On | On | Required | Required | Required |

No sample supplies the retired `workflowGuides` answer. Every sample checks that the installed tree and manifest omit retired workflow guides and Fabraik reference files. It also checks that the installed settings omit the retired key.

Linux jobs use `LINUX_TEST_RUNNER`. The Windows installed shards use the validated `WINDOWS_TEST_RUNNER` repository
variable, and the macOS installed shards the validated `MACOS_TEST_RUNNER` repository variable. The
[route selection contract](LOCAL-CI.md#select-a-route) owns their accepted values and exact runner labels; invalid
selections fail route selection. The Windows laptop selection deliberately changes the Windows coverage from hosted
Windows Server to Windows 11. It does not add a second Windows platform. The [local CI manual](LOCAL-CI.md) describes
the conditional route, activation prerequisites and recovery. Its service, entry-point and fence sources are prepared
configuration, not proof of installed or activated runners. This is Fabraik's own CI arrangement: `init` and
named-release update do not provision a customer's runner or copy these templates.

The [sample fixture](../scripts/integration/init-fixture.mjs) invokes the real `init` command into separate temporary
repositories. All samples use starter standards, no user interface and empty seat overrides. The
Git-hook install proves the format pages and parser pins in its pushed suite. Both-runtime samples record `crossFamilyReview:true`; single-runtime samples omit
it.

The repository samples, [empty](../scripts/integration/init-sample-empty.test.mjs)
and [existing-manual](../scripts/integration/init-sample-existing-manual.test.mjs), and the runtime samples,
[claude-only](../scripts/integration/init-sample-claude-only.test.mjs), [codex-only](../scripts/integration/init-sample-codex-only.test.mjs)
and [both-greptile](../scripts/integration/init-sample-both-greptile.test.mjs), check selected files and excluded paths,
manifest integrity, exact customer-manual preservation and an unchanged repeated install. They also check isolation
and refusal of corrupt settings without rewriting the target. Sweep-off samples carry no sweep check or sweep and
triage manuals. No sample schedules or exercises documentation routines.

The `existing-manual` sample is also a hostile checkout. Before init it holds a home marker and customer folders,
including a `supabase` folder. It also holds two customer scripts in its scripts folder and a readme that cites a
configuration file in the `supabase` folder. After init it uses a non-default epic label and a documentation lint that
counts the `supabase` folder as a path root. Line-ending conversion is on, and four session run marks are set for init,
the lint and the child suite. On all three platforms it first runs that adopter documentation lint. It then checks out
the installed pinned contract files with carriage-return line endings, and the installed drift check must report none
of them. The Herdr-only contract file is absent, since this sample has Herdr off. On Linux and Windows it then runs its
full child suite.
A home-marker path leak fails this sample, and so does a shared document that names a missing `supabase` path. So does
a drift check that compares line endings byte for byte.

Every sample validates its generated `npm run test:scripts` command, exactly
`node --test --test-concurrency=2 "scripts/lib/*.test.mjs"`. On Linux, all five samples stage their
installed files and run that command. On macOS, only `both-greptile` does, and on Windows, only `existing-manual`. The
other four on each retain all installation acceptance checks and emit an explicit full-suite omission diagnostic.

The command selects the tests its manifest delivers, plus the carried `doc-lint.test.mjs`. It does not run Fabraik's
source-only installer or integration tests, or a customer's application suite. Init does not add the canonical
`npm run test:installed` command to customer packages. The integration proof repeats from a Fabraik source checkout with
`npm run test:installed`, which composes the installed layout in a temporary copy and installs its packages there.

A separate fresh `both-greptile` install supplies the
[real Git-hook proof](../scripts/integration/init-hooks.test.mjs). It runs `npm install --no-audit --no-fund` so push
lint actually executes. It refuses a commit with a malformed reviewer and accepts the repaired commit. It first
refuses a direct push before the gate exists on remote `main`. Native Git object transfer then represents the
installation merged through a pull request. After that, one documentation-only push to the local bare remote succeeds
with lint. The hook refuses code, mixed code and documentation, and gate or helper
rewrite pushes without moving `main`. These are
representative Git-hook outcomes, not every possible guard case.

The fake GitHub command answers board verification only during init; pushes use the local remote. The proof exercises
no live GitHub board, provider review or Greptile connection. Dependency installation reuses the native npm cache and
still needs access to the npm packages. The wire fixture resolves the generated package's declared dependency ranges
at run time, independently of the source checkout's lockfile. Its dependency versions and outcome apply to that run.

Each platform therefore constructs seven fresh installations, the five samples, the second `empty` installation
the `existing-manual` test contaminates for its isolation proof and the hook install, plus the four upgraded installations of [the release upgrade
tests](#release-upgrades-from-real-tags). Linux executes seven full installed suites: the five dependency-free sample suites and two
upgraded ones. macOS executes one, `both-greptile`; [the macOS coverage map](TESTING-STRATEGY.md#macos-installed-coverage)
names what each omission leaves observed. The dependency-installed hook install runs no suite. Windows executes one full suite: dependency-free
`existing-manual` through the generated npm command. It also runs the dependency-installed `both-greptile` hook install.
There, a focused run covers the profile-dependent tests.

Windows does not execute full child suites with a runtime absent, in the empty-repository sample, or with Greptile
enabled without dependencies. Linux retains those contexts. The retained `existing-manual` suite includes the
runtime-owned `test-output-filter.test.mjs`, `codex-hook-adapters.test.mjs` and
`codex-hooks-windows.test.mjs`, with their capability skips. The conditional canonical Windows hook-test step, on the
second Windows shard, selects none of them, as [the testing strategy](TESTING-STRATEGY.md#6-which-suites-run-where) says.

The samples compare the installed `resume` and `cross-review` skills with their authored bytes. Their configured routes use
same-family review for a single runtime, and cross-family review where the two-runtime policy calls for it. They use
the Greptile add-on where enabled and required by the tier. These observations establish configuration, not a live
assistant following that route. Git-hook execution and direct runtime-handler tests also do not establish that an
assistant loaded and activated its hooks.

In interactive Claude Code, activation needs accepted workspace trust and a check of the active hooks, under
[Claude's hook rules](https://code.claude.com/docs/en/hooks#workspace-trust). Codex requires a trusted project layer
and review of each current hook definition through `/hooks`, as
[official OpenAI documentation](https://developers.openai.com/codex/hooks/#review-and-trust-hooks) describes.
Fabraik's shell hooks still need Git for Windows, even where
[Claude itself can run with PowerShell alone](https://code.claude.com/docs/en/setup#windows).
[Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md) has the steps.

Run diagnostics identify the source commit, dirty-tree state, the pull-request head when available, and the
operating-system release and architecture. They also record Node and Git versions, sample settings and child-suite
pass, fail and skip counts. Pull-request runs test GitHub's merge result; its checked-out commit is distinct from the
pull-request head. A successful Windows run covers only its actual account's symbolic-link capability, not both
accounts with and without that permission.

The configured laptop route has no native execution or account and capability evidence until those observations are
recorded. A source check, inherited progress label or another repository's guest result is not a Fabraik Windows pass.
Full canonical Windows-suite and account-specific limits remain in the
[testing strategy](TESTING-STRATEGY.md#6-which-suites-run-where). Portable fixture installation is separate from
[real-consumer adoption, issue 35](https://github.com/zaingulel/fabraik/issues/35).

## Release upgrades from real tags

The [installed upgrade tests](../scripts/integration/upgrade-fixture.mjs) use synthetic legacy predecessors and the
candidate source tree. One predecessor has no release record; the other has a locally tagged receipt. A tagless public
tree is also exercised. The tests use stand-in release responses, not published assets or real adopter repositories.

| Baseline | Documentation site | Herdr | Home marker | Full shared suite |
|---|---|---|---|---|
| Unrecorded predecessor | Off | Off | None | Linux |
| Unrecorded predecessor | Online | On | None | No |
| Recorded predecessor | Local | On | None | No |
| Recorded predecessor | Off | On | One enrolled project, with repository id and board | Linux |

The cases check update and receipt, customer files, index and manual preservation, settings, check, and drift refusal.
The enrolled-Home case requires the upgraded Home's own sweep and `follow-main` tests on the captured Codex terminal
records to pass with Herdr on.
They do not prove a live release or a real adopter migration. The script tests retain the verified guide retirement cases.

For operator replay, copy the recorded Home and representative adopter baselines into isolated repositories. Preserve
installed commits, settings, modes and receipts. Keep their verified origin for the delivery check, or double its lookup
against the verified identity. Isolate Git and delivery state. Read each private predecessor asset from its original
repository and retain its proof, baseline references and recovery records in operator-controlled storage. Stop if a
required baseline or proof is unavailable.

Prepare an isolated public candidate with the reviewed tree, public manifest identity and matching origin. Stage the
changed `src/` sources, run `node scripts/lib/factory-commit.mjs`, commit with candidate release notes, and build the
asset from that exact commit.
Record its tag, commit and digest. Locally tag that commit for fresh tagged init and serve those exact asset bytes through
a public response double. Exercise fresh init, both copied adopter migrations and check. After a disposable commit,
repeat the update at the same release. Compare receipts, affected files, modes, index and customer bytes. This proves
candidate behavior only. [Public publication](INSTALL-RELEASE-REFERENCE.md#public-publication) requires approval before
the draft and live replay after publication. Live adopter changes follow their own approval routes.

## Limits

- Under an organisation, you make the board by hand and the command verifies it.
  [The questions](INSTALL-INIT-REFERENCE.md#the-questions) say which answers create a board.
- Init refuses a file at a path this install leaves out, such as the other runtime, an add-on or the documentation
  sweep. The installed check requires those paths to hold nothing.
- The initial install merges through a pull request. Later direct documentation pushes depend on the
  [customer gate and GitHub bypass permission](INSTALL-DOC-ROUTE.md); an absent gate refuses the route. Declining the
  default preserves any existing gate and its behavior.
- The command does not create the labels or the rulesets and does not run `npm install`.
  [After it runs](INSTALL-WORKFLOW.md#after-it-runs) names each of those steps.
- The starter workflow needs a committed `package-lock.json` and runs no Windows lane. A release update does not
  update its action pins.
- Document lint reads the documents of the project from then on and reports their dangling links, a kept document
  index included.
- The four carried files keep the comments Fabraik wrote in them. Init refuses one that exists and differs on a second
  run, as on a first.
- Repeated init is no configuration migration. It accepts a GitHub board configuration only within the
  [generated-format boundary](INSTALL-INIT-REFERENCE.md#board-configuration-format), so a file outside it needs
  normalizing first. [What it writes](INSTALL-INIT-REFERENCE.md#what-it-writes) says what a board configuration must
  hold.
- Init refuses a document path that holds a space, or that runs through a linked folder or a `.git` folder. It treats
  a second spelling of a fixed path as a link, and refuses it where a document already sits there.
- Init never rewrites a manual that already holds the shared section. So it refuses one whose own part the installed
  test would reject, until you put that part right.
- The `lint` script this command adds reads every `.mjs` file under `scripts/`, your own included, by the rules of the
  workflow. It parses any `.js` or `.cjs` file there too, and needs ESLint 9 or later.
  [What it keeps](INSTALL-INIT-REFERENCE.md#what-it-keeps) says what a kept `lint` script needs.
- The pre-push hook refuses before lint or tests when it cannot find installed ESLint. A retry needs the root
  dependencies that [After it runs](INSTALL-WORKFLOW.md#after-it-runs) installs.
- A repository that keeps files in Git Large File Storage (LFS) needs `git-lfs` on every machine that pushes.
  Installing the hooks displaces the hook Git LFS installs. So the pre-push hook uploads a push's LFS objects as its
  last step, and refuses before lint or tests where `git-lfs` is missing.
- `git lfs install` inside the repository conflicts with that hook and displaces Git LFS's other lock hooks too. The
  `git lfs update --force` it suggests overwrites `.githooks/pre-push` and removes every gate.
  `git lfs install --skip-repo` sets up Git LFS without writing repository hooks, so it leaves every gate in place. A
  committed `.lfsconfig` chooses where objects and credential requests go; the [hooks README](../src/.githooks/README.md)
  has the rest.
- `init` records no checkout commit. For a fresh install from a copy at a release tag, it records the release baseline only after it proves the copy equals that release.
  [The installed release baseline](INSTALL-CHECK.md#the-installed-release-baseline) says how check and update get one.
- The script-suite evidence for update and check uses synthetic releases and a synthetic adopter sample. The
  installed upgrade tests also use synthetic predecessors and stand-in responses. Operator replay provides separate
  real-baseline evidence.

## Next steps

- [Install the workflow](INSTALL-WORKFLOW.md) has the install steps this evidence stands behind.
- [Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md) has the steps that activate the hooks in each runtime.
- [The documentation route](INSTALL-DOC-ROUTE.md) explains the direct documentation push and its limits.
