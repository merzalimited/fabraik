---
description: This page is the front page of the workflow guide. It shows how AI agents build software while the owner makes the decisions, and which page answers each question.
---

# The software factory

This workflow lets AI agents build and maintain software in a git repository while the owner makes the decisions that
matter. Use this page to see the whole workflow at once, and to find the page that answers your question.

![Fabraik Governed Software Factory Architecture showing six layers: Idea to Sliced Backlog, Multi-Project Home and Control Tower, Isolated Job Execution and Named Seats, Independent Review Evidence and Repair Stop, Human Governance Hard Guards and Chief Delegation, and Delivery Closeout and Release Lifecycle](../docs/media/fabraik-architecture.png)

*The six-layer factory map: requirements slice into isolated worktree jobs, independent models review against executed proof, three hard control layers protect human decisions, and closeout merges and cleans up automatically.*

The owner decides what to build and whether a finished change may ship. How a finished change reaches `main` depends on
the route its job runs on and on the `waitForOwner` key in the settings file.
[Merging on evidence](../src/.agents/skills/resume/references/merge-on-evidence.md) owns that key and every wait reason, and
[the Herdr merge route](../src/.agents/skills/resume/references/herdr-job.md#the-merge-route) owns a coordinator's job.

| | Merge on its evidence | A Herdr coordinator's job | Wait for the owner |
|---|---|---|---|
| Setting | `waitForOwner` set to `when-needed` or `on-screen` | Any `waitForOwner` value, which this route ignores | `waitForOwner` set to `always`, or left out |
| What starts each card | The owner starts a session, which takes the top startable card in `Ready` or the card the owner names. A pre-approved run can take startable `Ready` cards one after another | The coordinator, which takes startable `Ready` cards in board order | The owner starts a session, which takes the top startable card in `Ready` or the card the owner names |
| What waits for the owner | A card marked `show-me-first`; under `on-screen`, any change visible on screen; a card another wait reason holds | `show-me-first`, settings changes past Tier 2 and any deferrals or testing gaps outside [Chief's Claude Code exceptions](../src/.agents/skills/resume/references/chief-delegation.md#claude-code-review-approvals). The job fixes missing or failed required checks and missing screenshots | Every card |
| How a held card ships | The owner reads its decision card and screenshot, and says yes | The owner removes the marker or approves the request in the Queue panel or through the coordinator. In an open delegation window, Chief may approve eligible testing gaps, deferrals (including marked deferrals without a ticket) and routine repair, plan or `Backlog` questions | The owner reads its decision card and screenshot, and says yes |
| When the owner reads the decision card | Before the merge for a held card, after it for the rest | Before the merge for any held card (`show-me-first`, settings past Tier 2, deferrals or testing gaps), after it for the rest | Before the merge |

With [Herdr monitoring active](AI-WORKFLOW-job.md#runs-a-herdr-coordinator-starts), verified cleanup, safe `main`
updates and starting the first eligible card in an idle repository need no AI Coordinator turn. A waiting job or an
active launch reservation counts as work underway, so extra cards wait for the Coordinator's overlap check.

When you place a project on a Linux or macOS worker machine, automatic reconciliation starts its first eligible `Ready`
card there in Claude Code and retires verified merged jobs automatically. Outstanding `Needs owner:` comments, owner
messages, escalations and parked cards still go to the Coordinator.

Outside a Herdr coordinator's job, a missing setting means waiting for the owner. On any route, you can mark a card
`show-me-first` to inspect it (with its screenshot when it changes the screen) before it merges, or turn on plan
approval so agents wait for your yes before building.

Agents do the rest of the work under three kinds of machine control, as
[Enforcement and instruction](AI-WORKFLOW-enforcement.md) explains:

- **GitHub branch rulesets** refuse a merge until required checks pass (though an admin bypass can skip them).
- **Runtime hooks** check shell commands, helper handoffs and turn endings once the runtime trusts them.
- **Git hooks** check commits and pushes wherever git hooks are enabled.

Everything else is a workflow instruction the agents follow. Before work
[merges on its evidence](../src/.agents/skills/resume/references/merge-on-evidence.md), a board command checks that the
saved write-up's `Failed`, `Untested` and review lines are complete.

What the agents build is ordinary source code in a git repository, with its own architecture, tests, history and review.
Every decision reaches the owner in plain language so steering never requires reading diffs, while developers can still
inspect every line of code.

This guide explains the workflow and owns no rule. [`AGENTS.md`](../AGENTS.md) is the index every agent loads: it
holds the rules every session needs and names the home of every other rule. The skills under `.agents/skills/` own
the exact steps and commands. Where this guide and a rule's home disagree, the home is right.

## The map

The owner reads short decision cards and screenshots, not diffs. So the workflow puts two decisions in front of the
owner in plain language, and a third where the repository turns plan approval on.

```mermaid
flowchart TB
    accTitle: The owner and agent steps for one piece of work
    accDescr: The owner brings an idea and makes the decisions, and the agents interview, plan, build, verify, review and deliver, from the idea to a merged change.
    subgraph Owner["The owner"]
        O1["Bring an idea"]
        O2["Agree the breakdown into cards"]
        O3["Work-pick: queue or pick a card"]
        O6["Plan approval: one yes to the completed plan, only where the repository turns it on"]
        O4["Decide, only on an owner action the card does not name, or a changed outcome or trade-off"]
        O5["Push authorisation: one yes to the decision card and its screenshot, where the work waits"]
    end
    subgraph Agents["The agents"]
        A1["Interview, write the spec, propose cards"]
        A2["Take the top of Ready or claim the picked card"]
        A3["Plan"]
        A4["Build in bounded slices"]
        A5["Verify and review"]
        A6["Write the pull request body"]
        A7["Deliver: draft pull request, checks, merge"]
        A8["Close out: card to Done, worktree removed"]
    end
    O1 --> A1
    A1 --> O2
    O2 --> O3
    O3 --> A2
    A2 --> A3
    A3 --> A4
    A4 --> A5
    A5 --> A6
    A6 --> O5
    O5 --> A7
    A6 -.-> A7
    A7 --> A8
    A4 -.-> O4
    A3 -.-> O4
    O4 -.-> A4
    A3 -.-> O6
    O6 -.-> A4
```

Solid arrows show work that waits for your yes before merging. Dotted arrows show where work either merges on evidence
without stopping or pauses mid-job for plan approval, an unnamed owner action or a changed trade-off.

In order, one piece of work moves through four stages:

1. **Scope and queue.** You bring an idea; agents interview you, draft the spec and propose sliced cards. Once you
   approve the breakdown, you queue cards in `Ready` or pick one directly (`work-pick`).
2. **Plan and build.** Agents plan, build in bounded slices, verify, review and write the pull request body in a
   dedicated git worktree.
3. **Authorize if held.** You read a plain-English decision card (with screenshots for visual changes). Held work waits
   for your yes (`push authorisation`); unheld work merges on evidence and shows you the card afterwards.
4. **Deliver and close out.** Agents open the pull request (or use the direct documentation gate when eligible), merge
   via the local delivery lane or GitHub's native squash merge queue (`deliveryLane: false`), move the card to `Done`
   and clean up the worktree.

Between pick and delivery, a job interrupts you only in three cases: plan approval (when turned on), an unnamed owner
action (such as spending money or touching an external account), or a change to the approved outcome or trade-off.

[`AGENTS.md`](../AGENTS.md#owner-gates) owns what each decision approves, under "Owner gates". Every job runs in its
own worktree and logs every check's exit code.

### What is shared and what stays local

The workflow reaches a repository as the shared files listed in `.agents/factory-manifest.json`. Everything else belongs
to your product: `.agents/REPOSITORY.md`, the Surfaces table in `AGENTS.md`, settings, board values, CI and optional
gates. See [Two runtimes, one contract](AI-WORKFLOW-runtimes.md) and
[`AGENTS.md`](../AGENTS.md#shared-workflow-adoption).

You can run multiple projects from one private Home repository that holds the workflow and lists each project. See
[Install a home repository](../docs/INSTALL-WORKFLOW.md#install-a-home-repository).

Each Home job claims and moves cards on the project's own GitHub board and edits in a worktree of that project's clone,
while the session stays at the Home root. See
[the home job reference](../src/.agents/skills/resume/references/home-job.md).

You can also place coordinated projects on Linux or macOS worker machines (Git 2.45+ and Node 26.15.1+) for Claude Code
jobs, with Codex trusted on the worker for cross-family reviews. See
[Place projects on worker machines](../docs/INSTALL-WORKFLOW.md#place-projects-on-worker-machines) and
[Trust a worker machine](../docs/INSTALL-RUNTIME-TRUST.md#trust-a-worker).

A Codex primary reviewer can run in a visible Herdr child terminal so the job can verify which terminal completed
and which review it returned. Follow the [cross-review procedure](../src/.agents/skills/cross-review/SKILL.md#run-the-pair).

## Where to read what

Each row names a question and the one page that answers it. Every topic page has the same sections: a summary, a mental
model, how it works, where the rules live, failure modes and key files. So a topic's rules, failure modes and key files
are always in the same place.

| If you want to know | Read |
|---|---|
| What the owner decides, and when | [The map](#the-map), then [`AGENTS.md`](../AGENTS.md#owner-gates) under "Owner gates" |
| Why the workflow has this shape, from requirements to maintenance | [Why it is shaped this way](#why-it-is-shaped-this-way) |
| How an approved card becomes a merged commit | [The life of one change](AI-WORKFLOW-job.md) |
| How a Herdr coordinator takes cards and delivers its jobs | [Runs a Herdr coordinator starts](AI-WORKFLOW-job.md#runs-a-herdr-coordinator-starts) |
| How the weekly retro proposes workflow improvements | [From requirements to maintenance](#from-requirements-to-maintenance) |
| How repair budgets stop work that goes in circles | [The repair stop](../src/.agents/skills/resume/references/repair-stop.md) |
| Who does what, and how one agent hands work to another | [The seats](AI-WORKFLOW-seats.md) |
| How the agents file, track and move planned work on GitHub Projects | [The board](AI-WORKFLOW-board.md) |
| What a machine refuses, and what rests on an instruction alone | [Enforcement and instruction](AI-WORKFLOW-enforcement.md) |
| What counts as proof that a change works, and what a passing check cannot show | [The evidence bar](AI-WORKFLOW-evidence.md) |
| How Claude Code and Codex share one workflow, which layer owns each file, and what changes on Windows or in a cloud session | [Two runtimes, one contract](AI-WORKFLOW-runtimes.md) |
| What a pull request description holds, and what its review line means | [The review line](#the-review-line) |
| Why a repository has not received a change to the shared workflow | [`AGENTS.md`](../AGENTS.md#shared-workflow-adoption) under "Shared workflow adoption", then the [`shared-files`](../src/.agents/skills/shared-files/SKILL.md) skill |
| What is true of one repository alone: its product, own facts, grounding authorities and conventions | [`.agents/REPOSITORY.md`](../.agents/REPOSITORY.md) |
| What happens to a file, worktree or branch another job left behind | [Leftover rule](../src/.agents/skills/closeout/SKILL.md#leftover-rule) in the `closeout` skill, and its [Disposable job cleanup](../src/.agents/skills/closeout/SKILL.md#disposable-job-cleanup) section for the authority to delete one |
| The exact steps of a job | The [`resume`](../src/.agents/skills/resume/SKILL.md) and [`closeout`](../src/.agents/skills/closeout/SKILL.md) skills, and the external review add-on's own skill where [the add-on](#the-external-review-add-on) is on |
| What a term means | [The glossary](../GLOSSARY.md) |
| Where every other document is, and what each is for | [The document index](../docs/README.md) |

## Why it is shaped this way

An AI agent's typical failure is a plausible mistake, not a visible one. It writes a result that is consistent and
wrong, or a test that passes whatever the code does. It writes a pull request description that overstates what was
verified. The workflow answers that failure in three ways.

- **Slice by blast radius.** The agents cut work by how many behaviours, sources of truth and consumers a change can
  affect, not by file size. Each slice makes one verifiable claim, fits one build context and declares the files it
  owns. A one-line change to a shared resolver is riskier than a long isolated document. [The `resume`
  skill](../src/.agents/skills/resume/SKILL.md#4-plan) owns how the agents size a card before work-pick, and the one split
  it allows afterwards, under "4. Plan".
- **Route capability by the judgment that remains.** After planning, agents settle open design choices in the plan or
  split the slice so a bounded builder executes with no judgment left. Cost breaks ties only between equally reliable
  routes; mechanical discovery and edits run on cheaper seats, while only the few seats named in
  [`AGENTS.md`](../AGENTS.md#runtime-notes) default to the costliest models.
- **Treat evidence honestly.** A green check proves only what that check covers. A review with no comments is not a
  completed review. The agents report missing evidence as unavailable, never as a pass or a zero.

### From requirements to maintenance

The workflow covers the life of the code, not one change alone. Each stage leaves a durable record for the next: the
spec, cards and acceptance criteria, plan, commits and recorded evidence.

- **Requirements.** Use [`grill-me`](../src/.agents/skills/grill-me/SKILL.md) to settle requirements,
  [`to-spec`](../src/.agents/skills/to-spec/SKILL.md) to write the spec, and
  [`to-tickets`](../src/.agents/skills/to-tickets/SKILL.md) to slice it into demonstrable cards you approve before
  filing. You judge product outcomes, never code; see [the issue tracker page](../docs/ISSUE-TRACKER.md).
- **Delivery.** After work-pick, agents plan, build in bounded slices, verify and review the final tree. Repairs run
  within fixed per-scope budgets and stop early when work stops converging, such as when a fix breaks the opposite side
  of a promise (Opposed findings); only converging work can receive one approved extra pass. See
  [The life of one change](AI-WORKFLOW-job.md).
- **Maintenance.** Each new feature follows the same standing documents as the last. When you want a structural cleanup,
  run [`improve-codebase-architecture`](../src/.agents/skills/improve-codebase-architecture/SKILL.md);
  [`diagnosing-bugs`](../src/.agents/skills/diagnosing-bugs/SKILL.md) recommends it when a bug has an architectural
  cause.
- **Retrospective and docs.** Code changes update their own affected documentation in the same job under the three-tier
  [documentation standard](../src/docs/DOCUMENTATION-STANDARD.md). Where configured, the weekly retro files proposal
  cards and changes nothing else, as [The board](AI-WORKFLOW-board.md#proposals-from-the-weekly-retro) explains.

### How focused work stays coherent

Each working context holds one task, so it carries what that task needs rather than the whole job. Four mechanisms
keep narrow slices aligned:

- **Durable records carry continuity.** Wide discovery runs on `explorer` so raw file listings stay out of the main
  context. Everything a later session needs lives outside memory: the card, spec, plan, git history and receipts.
- **Narrow contexts guard against lost detail.** A builder stops and asks whenever a plan leaves a choice open.
  [`AGENTS.md`](../AGENTS.md#compact-instructions) names what context compaction preserves, and
  ["Owner gates"](../AGENTS.md#owner-gates) requires re-asking any approval whose question left view.
- **Standing documents carry consistency.** Plans, builds and reviews follow
  [the coding standards](../docs/CODING-STANDARDS.md), [the testing strategy](../docs/TESTING-STRATEGY.md) and (for UI
  repos) [the design system](../docs/DESIGN-SYSTEM.md), so patterns carry forward without relying on memory.
- **Independent review challenges blind spots.** Set `"crossFamilyReview": true` in `.agents/factory-settings.json` to
  authorize reviews by the other model family, which derive claims before reading evidence as
  [the testing strategy](../docs/TESTING-STRATEGY.md#construction-modes) specifies. Without it, the writing family
  reviews its own work without prompting, and finished work waits for you at `check` unless you ask for the other
  family in chat.

  For single-owner tools, `"securityProfile": "personal-tool"` keeps real secret and guard checks while skipping
  hypothetical multi-tenant threats. A Home can also set this for an enrolled project that has no settings file of its
  own. Requested councils start immediately on your current service unless
  `crossFamilyReview` is on or you name specific runtimes. See
  [the settings reference](../docs/INSTALL-SETTINGS-REFERENCE.md) and
  [`resume` section 6](../src/.agents/skills/resume/SKILL.md#6-verify-and-review).

These are design intent, recorded with their reasons and costs. They do not guarantee correct or secure code, lossless
context or lower cost. No workflow document records a measurement of context retention, model cost or review yield
against another way of working. [The evidence bar](AI-WORKFLOW-evidence.md) explains what a passing check can and
cannot show.

## The rules that hold everywhere

Eight things hold in every repository that carries the workflow. They are what transfers to another product, and the first thing you look for when you adapt the workflow. Each item names the idea, and its link leads to the home that
states the rule:

1. One contract file every runtime reads, with skills for the steps and hooks for the guards:
   [`AGENTS.md`](../AGENTS.md).
2. Owner decisions in plain language: [`AGENTS.md`](../AGENTS.md#owner-gates) under "Owner gates".
3. One worktree per card, and a draft pull request the platform merges for each change off the direct route.
   The rules live in [`AGENTS.md`](../AGENTS.md#runtime-notes) under "Runtime notes" and
   [`AGENTS.md`](../AGENTS.md#publication-and-machinery) under "Publication and machinery".
4. Narrow seats, bounded handoffs and judgment settled in the plan:
   [`AGENTS.md`](../AGENTS.md#runtime-notes) under "Runtime notes".
5. One construction mode per claim, with exit codes a script records: [the testing strategy](../docs/TESTING-STRATEGY.md).
6. The selected tier's required reviews of the final tree, chosen by two questions about risk:
   [`AGENTS.md`](../AGENTS.md#review-and-visual-verification) under "Review and visual verification".
7. A board, git and documentation as three distinct stores, reconciled rather than assumed consistent:
   [`AGENTS.md`](../AGENTS.md#sources-of-truth) under "Sources of truth".
8. Evidence limits as visible as evidence successes:
   [`AGENTS.md`](../AGENTS.md#sources-of-truth) under "Sources of truth".

Each product adds its own protections in the Surfaces table at the end of `AGENTS.md`. There it names its
highest-consequence invariants and its own answers to the two review questions.

## The review line

Every pull request the `resume` skill delivers carries exactly one review line. The line makes the review that ran
before the pull request opened readable on GitHub. The Review section of [the pull request
template](../src/.github/pull_request_template.md) specifies its format. Any tool that writes or parses the line follows
it, in any repository, and a tool that disagrees with it is the defect.

The line sits in the Review section of a pull request body with five sections. The session writes the body with the
vendored `pr` skill. The body leads with what the owner decides on, and three collapsed parts keep the full supporting
evidence in the same body.

| Section | What it holds |
|---|---|
| Summary | The outcome in a few plain sentences, with a picture, a diagram, a tree or a diff sketch only where it shows something the sentences cannot |
| Not done | Anything skipped, deferred or uncertain |
| Merge Danger | The two answers the tier was chosen from, each with its reason. For a change whose parts answer the two questions differently, they are the answers of the part that set the tier, named in each reason, with one sentence on what the other parts take |
| Evidence | A before and an after, the screenshots of a visual change among them, and the plain Passed, Failed and Untested lines. Then, collapsed, the receipts a script wrote and any record of a carried receipt |
| Review | The review line and any declaration of how a review ran. Then, collapsed, each reviewing seat's verdict, every finding with its disposition, and one usage line for each reviewer pass the Usage view cannot show, as the `cross-review` skill specifies; raw usage blocks stay out of the body. A third collapsed part keeps the decision card the owner answered, which the weekly retro's card check reads |

The `pr` skill carries a template of its own. Where it differs from `.github/pull_request_template.md`, the
repository's template wins. [The `resume` skill](../src/.agents/skills/resume/SKILL.md#7-push-authorisation-owner-gate-two)
owns that rule, under "7. Push authorisation".

### The external review add-on

The external review is an optional add-on, off unless `.agents/factory-settings.json` holds `"greptile": true`. When
enabled, a `sign-off` change gets one extra review by Greptile on its draft pull request after the required reviews.

Connect the repository in Greptile's own dashboard before turning the add-on on. See
[the settings reference](../docs/INSTALL-SETTINGS-REFERENCE.md) for `greptile` and `externalReviewUnavailable`, and
[`resume` section 6](../src/.agents/skills/resume/SKILL.md#6-verify-and-review) for when it runs.

## Where to go next

- [The life of one change](AI-WORKFLOW-job.md) follows one card from the owner's pick to a merged commit.
- [The seats](AI-WORKFLOW-seats.md) shows who acts at each stage, and how work passes between them.
- [Enforcement and instruction](AI-WORKFLOW-enforcement.md) separates what a machine refuses from what rests on an
  instruction.
