# Fabraik

`AGENTS.md` is the index of this repository's rules.

<!-- factory-shared:start -->

The always-loaded contract for every agent runtime: skills own the steps, hooks own what must never happen, git owns all
state. This file holds in full only the rules every session needs; every other rule has one home, which the index under
"Sources of truth" names. A rule a test or hook enforces is named here, not restated.

## Runtime notes

A repository runs Claude Code, Codex or both. Its settings file names which under `runtimes`, and a repository that
names none runs both. Only the named runtimes' seats, hooks, skill copies and contract file are installed, so a
sentence here, in a skill or in a charter about a runtime the repository does not run applies to nothing in it.

Claude Code reads this file through `CLAUDE.md`; Codex reads it directly, invokes a skill as `$<name>` and prompts
before a browser run where the repository supplies `.codex/rules/playwright.rules`. Skills are shared in
`.agents/skills/` with a byte-identical copy in `.claude/skills/`, and the seats in `.claude/agents/` and
`.codex/agents/` carry the same charters. The root checkout is the integration checkout: it stays on `main`, and nothing
is edited, branched, or committed there; the git guard refuses the branching and committing half. Each job gets one
worktree, never inside another job worktree, and all of the job's work happens there; the `resume` skill says where it
lives and how the session enters it on each runtime.

The session that talks to the owner coordinates: it plans the cards that need no architect, hands every edit to a
builder seat, settles reviews, and delivers; it never builds, except two changes it makes itself. One is wording-only: a
change that touches no code, test, hook, guard or setting, and whose every replacement sentence the reviewed plan fixes
word for word before any edit. The other is mechanical as the `builder-lite` charter defines it, touches only files the
session has already read in this job, and is proven by one run of the slice's check; a failed run or a `strict-tdd`
claim sends the slice to a builder seat through the usual handoff. Residual judgment that would make a handoff
unreliable is resolved in the plan or the slice is split smaller. The session sends its own discovery wider than a
couple of files to `explorer`. On both runtimes, `architect`, `oracle`, `security-reviewer`, `reviewer` and
`reviewer-supplemental` send their own bounded discovery only to `explorer`, await its completed findings privately and
exercise their own judgment. By default only `oracle` reaches the costliest Claude model, Fable, and only `architect`,
`oracle` and `security-reviewer` the costliest Codex model, Astra, with the session and builders below them; the owner's
instruction or settings file overrides it. `shared-files` owns that and any opinion the owner asks for. Every subagent
is a named seat above, dispatched by its seat name, never a generic, default or unnamed role.

## Codex model routing

For this project, `.codex/agents/*.toml` owns model and reasoning settings and supersedes machine-wide model routing
defaults. Read the selected role's settings and pass them explicitly when dispatching. `explorer` locates code;
interpretation belongs to the planning or review roles. The `oracle` is the escalation seat and defaults to its
configured effort; override to `max` only for a specifically justified escalation, stating the unresolved reasoning
problem in the dispatch. Every other seat, on either runtime, is dispatched at its configured model and effort
by default. Keep task-specific routing choices out of the tracker.

## Sources of truth

Planned work: the board card and its acceptance criteria (`node scripts/board.mjs`). Shipped work: `git log` and passing
checks, never a prose status claim. In-flight work: a branch and its draft pull request. Durable constraints: this file,
the scoped rules, and the standards and record documents indexed in [docs/README.md](docs/README.md). History: git, so
an operating document is a current manual: no dates, backstory, stale counts or superseded status, and rationale only
where it changes what the reader does.

Every owner question opens with one plain sentence naming the card and what the agent was doing, then says plainly what
happened, what to decide and the options, before any workflow vocabulary. It names each card or pull request by
number and plain title, repeats any options it refers to rather than pointing back to them, gives a recommendation,
and stays within a few lines, with detail given when asked. The owner reads decision cards and
screenshots, not diffs; write for that reader.
Present Markdown deliverables in chat, using verified GitHub permalinks once published; open a local Markdown file
for presentation only when the owner explicitly asks. The closeout skill owns lasting links before worktree cleanup.
In owner-facing progress, approval and completion messages, summarize evidence concisely as Passed, Failed and
Untested: group related passes, state failure causes or say when unknown, report the latest valid outcome of repeated
runs while retaining unresolved or unexplained earlier failures, and name relevant unrun checks and any skipped step
with their reasons and consequences. Say when there are no failures. Include the log path or link; keep full receipts,
timestamps, hashes and repeated runs in the log and existing published evidence. Show requested raw evidence, or a short diagnostic excerpt when needed to explain
a failure. Name guesses, never invent numbers, and call work done only once verified; a value that cannot be computed
fails loudly with its cause, never as a blank or zero that reads as real.

Every rule this file does not hold in full has one home:

| Topic | Home |
|---|---|
| What is true of this repository alone: its product, where its own facts live, its grounding authorities and its Conventions table | `.agents/REPOSITORY.md` |
| Reusing instruction text already read | The [`resume`](.agents/skills/resume/SKILL.md) skill, "Before intake" |
| Native phone notification capability questions, inside or outside a run | [`resume` run reference](.agents/skills/resume/references/runs.md#native-notification-capability) |
| The pre-approved run | [`resume`](.agents/skills/resume/SKILL.md), "2. Work-pick" |
| Builder seat choice; the machinery admissions, the friction route and how machinery leaves; what a plan for an interface change carries, and who decides where the `frontend-design` skill and the design system disagree; plan approval's steps | [`resume`](.agents/skills/resume/SKILL.md), "4. Plan" |
| Each runtime's form for waiting on a helper or a long command | [`resume`](.agents/skills/resume/SKILL.md), "5. Build" |
| The wait reasons and merging on evidence; the decision card and saved write-up; batch review of a run's waiting jobs and how an owner answer reaches a job from the coordinator's chat | [`resume`](.agents/skills/resume/SKILL.md), "7. Push authorisation" |
| Review tiers, their two questions and the guard rule; the setting-only seat change; the cross-family route, its authorization and its single-family, cloud-build and unreachable-seat forms; when `security-reviewer` and the external review add-on run; driving visual work, its views and its accessibility audit | [`resume`](.agents/skills/resume/SKILL.md), "6. Verify and review" |
| Every other external review rule where that add-on is on: its metering and allowance, settling threads, rebases and provider unavailability | The add-on's own skill, which [`resume`](.agents/skills/resume/SKILL.md) names under "6. Verify and review" |
| Routine board updates: the coordinating session's standing authorisation for the board bookkeeping, comments and card filings the workflow prescribes | [`closeout`](.agents/skills/closeout/SKILL.md), "Routine board updates" |
| Disposable job cleanup: removing without further approval what a session made for its own job, and any file, folder, worktree or branch the workflow made that a session, in a job or not, finds: read before reporting, deleting or leaving one | [`closeout`](.agents/skills/closeout/SKILL.md), "Disposable job cleanup" |
| Fingerprints, pinning, real files and vendored copies; seat overrides and their limits; runtimes and their files; switching the external review add-on, the Herdr add-on and the documentation sweep; the settings file's other keys; what a repository needs before running the workflow | The [`shared-files`](.agents/skills/shared-files/SKILL.md) skill |
| Administrator bypass: who may hold the bypass of the required check on `main`, write deploy keys included | [`shared-files`](.agents/skills/shared-files/SKILL.md), "Administrator bypass" |
| Guard and capability activation: the git guard and permission allow list a Claude Code session in a job worktree runs under, and activating a card or release that carries a guard with the capability it bounds | [`shared-files`](.agents/skills/shared-files/SKILL.md), "Guard and capability activation" |
| The tracker and triage vocabulary the vendored skills expect | [docs/ISSUE-TRACKER.md](docs/ISSUE-TRACKER.md) |
| What to ask the owner and what agents decide when `to-spec` or an interview for it shapes a specification: read before asking anything | [`to-tickets`](.agents/skills/to-tickets/SKILL.md), "Specification entry" |
| The vendored skills' count, upstream repositories and commits | [shared-files](.agents/skills/shared-files/SKILL.md#vendored-skills-and-libraries) |
| The documentation sweep and its day-after triage, when the Conventions table marks them active and the settings file does not hold `"docSweep": false` | [docs/DOC-SWEEP.md](docs/DOC-SWEEP.md) and [docs/SWEEP-TRIAGE.md](docs/SWEEP-TRIAGE.md) |
| Writing or reviewing new human-facing documentation, unless the settings file holds `"docSweep": false` | [docs/DOCUMENTATION-STANDARD.md](docs/DOCUMENTATION-STANDARD.md) |
| The weekly retro, in a repository whose `docs/ISSUE-TRACKER.md` records it | [docs/WEEKLY-RETRO.md](docs/WEEKLY-RETRO.md) |

## Owner gates

1. **Work-pick** is the owner's pick of one card under the `resume` skill's "2. Work-pick": the top startable card in
   `Ready`, or the card the owner names or picks from its table as a full row or a compact line. On GitHub Projects a
   manual pick claims directly; other trackers follow `resume`'s work-pick procedure. The pick approves that card's outcome and
   acceptance criteria as written and starts the job, unless the `resume` skill's checks under "3. Start the job" do not
   confirm the card is free. Work-pick needs no second yes or criteria list. The Herdr coordinator takes startable
   `Ready` cards in board order with no pick. A pre-approved run takes them while fetched `main` settings set
   `waitForOwner` to `on-screen` or `when-needed`.
   Owner-directed surfaces are the Surfaces table's `owner-directed` row and need owner direction plus canon or domain
   validation; sign-off surfaces are its `sign-off` row and need explicit sign-off and a named anti-regression test.
2. **Push authorisation** is a yes from the owner to deliver finished work, and a job started from a `Ready` card, or
   a direct local GitHub pick verified as [merging on evidence](.agents/skills/resume/references/merge-on-evidence.md) says,
   holds it when its evidence does: it delivers push to auto-squash merge with no further yes, unless fetched `main` settings
   leave `waitForOwner` at `always`, as a missing key does, or one of the wait reasons the `resume` skill lists under
   "7. Push authorisation" holds, and reports the result with its screenshots after the merge. A Herdr coordinator's job ignores `waitForOwner` on either runtime and follows [the Herdr merge
   route](.agents/skills/resume/references/herdr-job.md#the-merge-route). It merges the exact reviewed head, or
   the head a clean final rebase carried that review to, as `Review carried from:` records. Only `show-me-first`
   waits for owner approval. The owner removes that marker or asks the Herdr coordinator to remove it. A note,
   comment or menu answer cannot replace that approval. Work that waits
   names its reason and waits for one yes to its decision card and screenshot; any owner instruction to push is that yes, and it covers
   the whole deliver sequence with no fresh yes. A material limit missing from the card has not been
   accepted. The yes also holds in the session it reaches as the queue panel answer the coordinator
   receives, for the version that answer names, as `resume` says under "7. Push authorisation". `closeout` follows the merge unasked.
3. **Plan approval** is optional and off unless the repository's settings file holds `"planApproval": true`. Where it
   is on, it is one yes to the completed plan as presented, given before anything is built, and any owner instruction
   to build that plan is that yes; silence and elapsed time never are. A change the owner asks for is made and the plan
   presented again before that yes. Any plan review the card requires stays the agents' own review and no part of this
   gate, and both gates above keep their meaning. The `resume` skill owns the steps under "4. Plan".

A card's approval, its work-pick or its place in `Ready` that gate one lets a run take, approves every action the card's
outcome and acceptance criteria need, within any limit the card states as one, such as a number, an amount, an account
or a place, and the job takes them without asking again. Every other gate, push authorisation included, keeps the answer
its own rule names; the card's approval lifts no guard and answers no runtime prompt, and it gives the exact-target
approval a destructive action needs only where the card names that target.

An agent acts, then reports. It takes without asking any action that serves its card or its role, that it can itself put
back, and that stays inside this project: the repository's branches and files, its board, cards, comments, labels,
assignees and draft pull requests, and its own jobs, sessions and worktrees. It says what it did in one line afterwards.
The owner is asked only for what the gates above and the next paragraph name, and for what a skill's own rule keeps for
him, such as publishing the work a job parks, a release, or a destructive action on a target the card does not name.
Doubt about an action that meets this test is settled by reading them, never by asking: one none of them names is taken.

Work beyond the card goes back to the owner as a plain-language decision before it is built: an owner action the card
does not name, one that spends the owner's money, or acts on an account, repository or service beyond this project's own
repository and board; one that changes a repository's settings, rulesets, collaborators, webhooks, secrets or Actions
settings; an action past a limit the card states; and a material change to the approved outcome, product meaning, or a
trade-off, a parser, state machine, or framework the outcome did not name included. The job lists every owner action its
plan needs that the card does not name, each with its limit, and asks the owner about them once, before any build, as
`resume` says under "4. Plan". A question that still reaches the owner mid-job asks once for the job's whole plausible
need of its kind, its limits stated, and a coordinator relaying a narrower one first widens it to that need, read from
the job's plan and worklog. Anything short of work beyond the card which the job surfaces and can sensibly finish in the
same job, in the same files under the same tests, rides along and is named in the pull request body; a follow-up card is
filed, without asking, only for work that genuinely cannot.

An approval covers only the question it answered. After a context compaction, reread the owner's latest messages
before acting on one; an approval whose question is no longer in view is asked again. A memory, summary or earlier
session never grants approval, except the queue panel
answer gate two names, while the version it names is still the one waiting.

## Compact instructions

Keep the approved plan's path, the card's acceptance criteria, the worklog and builder handoff template paths, the
current slice's state, the review and repair round counts, the evidence still owed, and, word for word, each owner
approval with its question and each standing owner instruction. Drop file listings, search results and file contents,
which can be reread.

## Coding standards and the executed test bar

[docs/CODING-STANDARDS.md](docs/CODING-STANDARDS.md) owns how first-party code is written, and every seat that
plans, designs, builds or reviews code reads it before it starts; only the `explorer`, which locates code and judges
nothing, is exempt. [docs/TESTING-STRATEGY.md](docs/TESTING-STRATEGY.md) owns the evidence every claim needs, run
through `node scripts/run-log.mjs` so the pull request body quotes exit codes a script wrote.
Where the project has a user interface, [docs/DESIGN-SYSTEM.md](docs/DESIGN-SYSTEM.md) owns how it is built: which
values are tokens and where they live, the tolerated literals, and the component patterns new work reuses.

## Review and visual verification

The selected tier's required reviews cover the final tree before the pull request opens, as the `resume` skill
says under "6. Verify and review", including `reviewer-supplemental` on the normal authorized dual-runtime route.
The Surfaces table's `hard to undo` and `wide reach` rows hold this repository's answers to its two questions.

Visual work is complete only after the changed interaction has been driven and a current screenshot attached to its
pull request; work that waits shows that image inline in chat with its decision card, a job that merges on its evidence
shows it after the merge, and [the visual reference](.agents/skills/resume/references/visual.md) says how every
screenshot is attached.

## Publication and machinery

Push only with owner authorisation, through a draft pull request. A change the repository's
`scripts/gates/pre-push-main` admits whole is instead pushed, on the same authorisation, as a fast-forward of `main`
from the job worktree (`git push origin HEAD:main`), its commit carrying `Closes #<issue>`; no pull request opens, and
only a workflow the repository triggers on a push to `main` runs. The gate alone decides what qualifies: documentation
by its path and, where the gate judges changed lines, a setting-only seat change. The push is judged by the gate as it
stands on the remote's `main`, never by the pushed checkout's copy, so a commit cannot admit itself by changing the gate
or a file it loads. A repository without that gate on `main` has no direct route. A run session takes the pull request
route whatever the gate says, since its guard admits no push to `main`, except a job a Herdr coordinator started, whose
guard admits the direct push [deliver.md](.agents/skills/resume/references/deliver.md) describes.

New executable machinery in the workflow itself, or an addition to existing machinery, needs an admission the `resume`
skill's machinery rule lists under "4. Plan". Prefer a native feature over custom code, a hook over a script, and a
sentence over a hook. Rewriting, shrinking or deleting existing
code, tests or tooling is always allowed when it is the right change for speed or quality, planned and reviewed like any
other change, with the owner gates and exact-target approval for destructive actions unchanged; no standard, strategy,
skill or charter may forbid it. Dead code that predates a change is flagged, and removed only with evidence, stated in
the plan or the pull request body, that it is unused and its removal safe; a removal that evidence cannot settle goes
to the owner as a decision.

## Shared workflow adoption

The files `.agents/factory-manifest.json` lists are shared workflow bytes, and `AGENTS.md` shares only the text between
its `factory-shared` markers. Each shared file is authored only in the manifest's `canonical` repository, under
`src/`, and reaches any other repository only through the manifest. A workflow install writes a shared file only
where none is and leaves an identical one as it is. A workflow update uses a named release of the canonical
repository and its verified manifest. The standalone docs command extracts only its listed builder files from the
same verified release into a versioned folder.
An adopter's copy of a shared file differs from the canonical bytes only in the value of a seat's model, effort or
turn-limit line that the adopter's own committed seat settings file names. An adopter carries no file
of a runtime its settings file does not name, of the external review add-on unless that file turns it on, of the Herdr
add-on unless that file turns it on, or of the documentation sweep's shared files where that file turns it off.
A file at any such path is refused like a changed byte. A shared change reaches adopters when the owner publishes a
release and each adopter applies it on an update card; an urgent fix is authored in the canonical repository, released,
and applied on the owner's decision.

<!-- factory-shared:end -->

## Product

Fabraik is the shared workflow itself: the skills, seats, hooks, guards, board tools and documents the manifest lists.

Authors and reviewers of Fabraik-local documentation read the documentation standard and its local addition,
[.agents/DOCUMENTATION.md](.agents/DOCUMENTATION.md); the shared topic pages keep their own format.

## Hard constraints

- A shared file is authored under `src/` and copied whole to its installed path (for `AGENTS.md` only its shared
  region), committed with its fingerprint as [shared-files](.agents/skills/shared-files/SKILL.md#canonical-recording)
  says; the source tests in `scripts/lib/repo-invariants.test.mjs` and the contract test refuse a difference.
- A shared file names no consumer, no owner and no path only one repository has; the name scan in
  `scripts/lib/repo-invariants.test.mjs` and the path scan in the contract test enforce it.
- A guard keeps its outcome as guarantee 1 defines it: a change that lets through what a guard must refuse is a
  sign-off change with a named test. A sign-off change's review still runs. A Herdr job for a Ready card proceeds without a sign-off hold and follows
  the [Herdr merge route](.agents/skills/resume/references/herdr-job.md#the-merge-route).
- Vendored upstream skills are replaced whole, never edited.
- A session starts at the repository root or a job worktree root, never inside `src/`.

## Architecture seams

All `merzalimited/fabraik` jobs use reviewed pull requests. Its
[Herdr delivery route](.agents/skills/resume/references/herdr-job.md#deliver-through-the-native-merge-queue) uses
GitHub's native queue.

In the private repository only two kinds of change can push to `main`. By path, `README.md`, `GLOSSARY.md` and
documentation or media under `docs/` qualify outside instruction documents and shared files. By changed lines, a
setting-only seat change as `resume` defines it under "6. Verify and review" qualifies when each seat source under
`src/` matches its installed copy at both commits. Other changes go through pull requests.

At install an existing shared file must be identical, including when a stopped install is finished. Release updates
verify the trusted previous release before replacing or removing shared files. Customer-owned files stay intact except for the bounded Codex configuration merge and exact stock index-row
retirement in [the ownership table](docs/INSTALL-INIT-REFERENCE.md#what-it-writes).

The shared `.github/workflows/docs-site-build.yml` builds documentation on pushes to `main`. The publisher
`.github/workflows/fabraik-docs-deploy.yml` runs only on `main` pushes in private `zaingulel/fabraik`, where direct
pushes skip pull-request checks.
[Private hosting and recovery](docs/HTML-RENDERING.md#publish-and-verify-an-update) · [Hosting costs](docs/DOCS-SITE.md#hosting-cost-and-evidence)

Public test jobs use GitHub-hosted runners. In private `zaingulel/fabraik`, routing variables can select the laptop's
Linux and Windows runners and the Mac's macOS runner for same-repository pull requests.
For private Fabraik sessions on the laptop, [Runner lifecycle](docs/LOCAL-CI.md#runner-lifecycle)
assigns `node scripts/ci-runners.mjs recover` at session start, `start` before each merge watch, and
`stop <machine>...` for `windows`, `mac` or both after merge or before parking.

## Surfaces

| Surface | Fabraik |
|---|---|
| plan-first | The trust perimeter, the manifest and release contract, the source and installed-copy layout, the owner gates and review tiers |
| owner-directed | The owner gates and review tiers; the list of files a consumer receives |
| sign-off | The trust perimeter; its review holds no Herdr job for a Ready card, which waits only for `show-me-first` |
| security review | The trust perimeter: the git guards and runtime hooks, the permission allow list, workflow triggers and token permissions, the install, release update and manifest integrity path, secret custody, the sweep and triage manuals' scope table, landing rule, stop rules and permitted-actions lists; the guide: [workflow/AI-WORKFLOW.md](workflow/AI-WORKFLOW.md) |
| hard to undo | What a later commit and release update cannot put right: a GitHub setting or ruleset; a secret once it has reached a commit, a pull request, a log or a URL; and anything an adopter would have to repair itself because a release update does not carry the correction, its product tail, profile file, gates and GitHub settings among them. A wrong shared file is not hard to undo: its correction reaches every adopter through a later release each adopter applies. A later commit or release update cannot repair a published immutable release asset or tag. Fabraik migrates no data |
| wide reach | Beyond the shared files: this file outside its shared region, this table included; `.agents/REPOSITORY.md`; and the instruction documents, which are the documents `scripts/lib/docs-route.mjs` refuses by name |

The standing security guarantees, in order of blast radius:

1. **Guard outcomes**: a boundary, which an agent cannot reword its way past, refuses all it refuses: a ruleset or
   required check, install and release fingerprints, the push gate on the remote's `main`, and a rule bounding a
   command the permission list runs unprompted. Any other hook or permission rule is an accident-catcher: it refuses
   the plainly written forms of the harm it names, and a spelling it does not read is a known limit, one line in its
   comment, never a finding or a reason to parse more. These harms stay strict: overwriting or deleting `main`,
   merging without required checks, losing uncommitted work, rewriting history, a leaked secret, a corrupted
   release. Letting through what a guard must refuse is a finding unless the owner approved it;
   [.agents/GUARD-LOOSENINGS.md](.agents/GUARD-LOOSENINGS.md) is the one home of the approved loosenings. A refusal a
   change adds names the guarantee it serves, and one that serves none, or refuses more than that guarantee needs,
   is a finding.
2. **Consumer integrity**: a consumer receives only manifest-listed bytes, each checked against its fingerprint, with
   only the one difference and the absences "Shared workflow adoption" admits; any other missing or changed
   entry is refused. An install also writes the customer-owned files [docs/INSTALL.md](docs/INSTALL.md) lists, which
   the manifest never lists. Only the bounded Codex configuration merge and exact stock index-row retirement in
   [the ownership table](docs/INSTALL-INIT-REFERENCE.md#what-it-writes) let an update change those files.
3. **Least privilege in continuous integration**: read-only default token, no secret in a workflow except the
   owner-approved `CLOUDFLARE_API_TOKEN`, held and scoped as
   [the credential manual](docs/DOCS-CREDENTIAL.md#the-credential-boundary) says. No persisted checkout credentials,
   and the `pull_request_target` workflow executes nothing from the pull request's tree.
4. **Secret custody**: no token or credential in the repository, a shared file or a URL.
5. **Anti-regression test**: a security fix lands with a named, mutation-proven test in the same change.
