---
description: This page lists every Fabraik document with its kind and one line on what it is for.
---

# Document index

One line per document, so you or an agent can find the right one without opening several.

Kinds: **explanation** describes the system as built; **instruction** tells you or an agent what to do; **record**
captures a decision or measurement.

| Document | Kind | What it is |
|---|---|---|
| [AGENTS.md](../AGENTS.md) | instruction | The index every agent loads: the rules every session needs in full and a pointer to the skill or document that owns every other rule, in the shared workflow region followed by Fabraik's own product tail. |
| [.agents/REPOSITORY.md](../.agents/REPOSITORY.md) | instruction | Fabraik's profile file: its product, where its own facts live, its grounding authorities and its Conventions table. |
| [.agents/GUARD-LOOSENINGS.md](../.agents/GUARD-LOOSENINGS.md) | instruction | The one home of the guard loosenings the owner has approved, which the first standing security guarantee in `AGENTS.md` points to. |
| [DOCUMENTATION-STANDARD.md](DOCUMENTATION-STANDARD.md) | instruction | The shared standard for human-facing documentation: the format pages, documents rendered in place with one home per fact and relative links, reader purpose, coverage, Mermaid diagrams with text equivalents, reconstruction from sources, evidence and maintenance. |
| [.agents/DOCUMENTATION.md](../.agents/DOCUMENTATION.md) | instruction | Fabraik's local addition to the documentation standard: the documents it renders in place, its examples, sources and maintenance, and the quality bar that judges its pages, the shared guide pages and the landing page. |
| [RESEARCH-factory-record-storage.md](RESEARCH-factory-record-storage.md) | record | Storage and capture research comparing SQLite, Collector files, SigNoz Community, Langfuse, LangSmith and Arize Phoenix, including local session content, inline child prompts in Claude and Codex, standalone and Herdr child capture, the default Codex child-tool gap, the installed Claude and Codex child assignment recorders and independent event evidence. |
| [RESEARCH-review-pair-benchmark.md](RESEARCH-review-pair-benchmark.md) | record | The method, pre-declared target, budget, coverage limits and recorded results of the benchmark that replays frozen pull requests through the review pair: sealing, leak detection, adjudication and metrics. |
| [RESEARCH-workflow-job-baseline.md](RESEARCH-workflow-job-baseline.md) | record | The baseline of three merged jobs under the workflow before any pilot change: elapsed time by step, coordinator and worker tokens, attempts and retries, missed, stale or invalid evidence, unavailable measurements and recurring friction. |
| [AI-WORKFLOW.md](../workflow/AI-WORKFLOW.md) | explanation | The guide's front page: what the workflow is and whom it serves, a map of the owner's decisions beside the agents' work, what is shared and what stays local, a routing table to the topic pages, why it is shaped this way from requirements to maintenance and documentation upkeep, the rules that hold everywhere, and what the review line records, with the external review add-on; the pull request template specifies the line's format. Every topic page has the sections `AGENTS.md` names under "Sources of truth". |
| [AI-WORKFLOW-runtimes.md](../workflow/AI-WORKFLOW-runtimes.md) | explanation | Guide topic page: how Claude Code and Codex share one contract, vendored skills, how shared files travel to an adopter, what the factory carries, what setup chooses and what stays yours, native Codex run chats, phone notifications, native Windows and cloud sessions. |
| [AI-WORKFLOW-seats.md](../workflow/AI-WORKFLOW-seats.md) | explanation | Guide topic page: which seat does what, handoffs, discovery on each runtime, one charter on two runtimes, plan review across model families and seat settings in an adopting repository. |
| [AI-WORKFLOW-job.md](../workflow/AI-WORKFLOW-job.md) | explanation | Guide topic page: how an approved card becomes a merged commit, stage by stage from the start of a job to closeout, with parking a job, runs without a pick and runs a Herdr coordinator starts. |
| [AI-WORKFLOW-board.md](../workflow/AI-WORKFLOW-board.md) | explanation | Guide topic page: what each board column means, how the board tools read, move and add cards, the toolkit in another repository, other trackers, the board's own automation and the weekly retro's proposals. |
| [AI-WORKFLOW-enforcement.md](../workflow/AI-WORKFLOW-enforcement.md) | explanation | Guide topic page: which controls a machine holds, through runtime hooks, git hooks and checks on GitHub, what each cannot establish, and why the rest stays an instruction. |
| [AI-WORKFLOW-evidence.md](../workflow/AI-WORKFLOW-evidence.md) | explanation | Guide topic page: how evidence is chosen for a change, construction modes, proving a check discriminates, recording each check and its receipt, checks before a merge, and review as evidence. |
| [CODING-STANDARDS.md](CODING-STANDARDS.md) | instruction | How first-party code is written, and where a first-party skill's text is placed. |
| [TESTING-STRATEGY.md](TESTING-STRATEGY.md) | instruction | Which evidence a claim needs and the executed bar it must clear. |
| [LOCAL-CI.md](LOCAL-CI.md) | instruction | Fabraik's private and GitHub-hosted CI routes on Linux, Windows and macOS: singleton limits, image ownership, fresh containers, guest resets and disposable Mac machines, activation gates, native evidence, maintenance and hosted recovery. |
| [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) | instruction | Tokens of the documentation's identity and the index of each surface's design system page. |
| [DESIGN-SYSTEM-SITE.md](DESIGN-SYSTEM-SITE.md) | instruction | The theme mapping and component patterns of the repository documents site. |
| [DESIGN-SYSTEM-HERDR.md](DESIGN-SYSTEM-HERDR.md) | instruction | The Agents delivery controls, queue panel and spaces list patterns of the Herdr add-on. |
| [DESIGN-SYSTEM-VIEWS.md](DESIGN-SYSTEM-VIEWS.md) | instruction | The Decisions, Floor and Board views the Herdr queue panel draws over the window. |
| [brand/README.md](brand/README.md) | explanation | The Fabraik logo set: which logo, mark, icon or favicon file to use where, with its clear space, smallest size, colours and type. |
| [HTML-RENDERING.md](HTML-RENDERING.md) | instruction | Build and preview the site locally, verify a private hosted release address, find public release documentation and recover a failed private deployment. |
| [DOCS-CREDENTIAL.md](DOCS-CREDENTIAL.md) | instruction | How to configure, replace or revoke the token that publishes the private documentation site, and what that token reaches. |
| [DOCS-ACCESS.md](DOCS-ACCESS.md) | instruction | How to protect every address that serves the private documentation site, add or remove a reader and collect live privacy evidence. |
| [DOCS-SITE.md](DOCS-SITE.md) | explanation | Background to the documentation site: which file owns each part of it, how a build and a deployment work, hosting cost and evidence limits, why Docusaurus renders it and what its tests prove. |
| [INSTALL.md](INSTALL.md) | instruction | Routing page: the page and section that hold each part of the install guide. |
| [GETTING-STARTED.md](GETTING-STARTED.md) | instruction | Tutorial: install Fabraik into a new GitHub repository, ship its setup card, then pick your first product card. |
| [INSTALL-WORKFLOW.md](INSTALL-WORKFLOW.md) | instruction | Install the Fabraik workflow into a new GitHub repository on a branch, from a fixed release. |
| [INSTALL-HOME-CHIEF.md](INSTALL-HOME-CHIEF.md) | instruction | Add an optional Chief advisor tab to a home, beside its Coordinator, with a portable starter charter. |
| [INSTALL-RUNTIME-TRUST.md](INSTALL-RUNTIME-TRUST.md) | instruction | Start each selected runtime with its supported permissions, and trust the installed project. |
| [INSTALL-SETUP.md](INSTALL-SETUP.md) | instruction | Confirm the safety floor through guided setup that waits for your confirmation, then complete the other starter documents through follow-up cards. |
| [INSTALL-ISSUE-TYPES.md](INSTALL-ISSUE-TYPES.md) | instruction | Make each card's kind a native GitHub issue type instead of a label, after installation. |
| [INSTALL-CHECK.md](INSTALL-CHECK.md) | instruction | Check an installed repository for blank starter pages, changed shared files, newer releases and manual size. |
| [INSTALL-UPDATE.md](INSTALL-UPDATE.md) | instruction | Update an installed repository to a named release, so its shared files match that release's verified bytes. |
| [INSTALL-MOVE-CARDS.md](INSTALL-MOVE-CARDS.md) | instruction | Move a markdown install's cards onto a GitHub Project board, in one direction only. |
| [INSTALL-QUEUE-PANEL.md](INSTALL-QUEUE-PANEL.md) | instruction | Install the Herdr add-on's queue panel on a machine, from the panel files a named release carries. |
| [QUEUE-PANEL.md](QUEUE-PANEL.md) | explanation | What the Herdr add-on's queue panel shows and gathers, where its data comes from and its limits. |
| [INSTALL-DOCS-SITE.md](INSTALL-DOCS-SITE.md) | instruction | Open the docs site on your computer, or publish it on a host you choose, with Cloudflare Pages as a worked example. |
| [INSTALL-INIT-REFERENCE.md](INSTALL-INIT-REFERENCE.md) | instruction | The `init` command: what it installs and writes, its questions, refusals and exit codes. |
| [INSTALL-SETTINGS-REFERENCE.md](INSTALL-SETTINGS-REFERENCE.md) | instruction | Every key of `.agents/factory-settings.json` with its accepted values, default and purpose, and when finished work waits for the owner. |
| [JOB-HISTORY.md](JOB-HISTORY.md) | instruction | The opt-in content-free per-job history: the v1 JSONL record and its golden fixture, where the files live, how to delete them, when each event is recorded, the failure line and the coverage limits. |
| [INSTALL-RELEASE-REFERENCE.md](INSTALL-RELEASE-REFERENCE.md) | instruction | The release format that `check` and `update` accept, and what a release number and its records mean. |
| [INSTALL-EVIDENCE.md](INSTALL-EVIDENCE.md) | explanation | What Fabraik's own tests show about `init` on each platform, and what an install does not prove. |
| [INSTALL-DOC-ROUTE.md](INSTALL-DOC-ROUTE.md) | explanation | How a documentation-only change reaches `main` by a direct push, and its permission limits. |
| `LICENSE` | record | Apache License 2.0 for first-party public Fabraik. Read it at the root of the [selected tag's checkout](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution). |
| `COPYRIGHT` | record | Merza Limited's copyright notice in the same tagged checkout. |
| `THIRD-PARTY-NOTICES.md` | record | Upstream origins, licences, retained credits and distribution inventory in the same tagged checkout. |
| [NEWCOMER-JOURNEY-TEMPLATE.md](NEWCOMER-JOURNEY-TEMPLATE.md) | instruction | The card you copy before a big release to check that a newcomer can install, ship a first card and update from the docs site alone. |
| [RELEASE-NOTES-TEMPLATE.md](RELEASE-NOTES-TEMPLATE.md) | instruction | Preparation-date and release-record template, including compatibility, evidence and reader decisions. |
| [releases/v0.1.0.md](releases/v0.1.0.md) | record | v0.1.0 prerelease preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.2.0.md](releases/v0.2.0.md) | record | v0.2.0 prerelease preparation notes: changes since v0.1.0, the same-tag adoption update and outstanding publication evidence. |
| [releases/v0.3.0.md](releases/v0.3.0.md) | record | v0.3.0 prerelease preparation notes: the retired checkout sync, the `shared-files` skill rename, the settings-after-install limit and outstanding publication and adoption evidence. |
| [releases/v0.3.1.md](releases/v0.3.1.md) | record | v0.3.1 prerelease preparation notes: the cleanup guard fix, root cleanup activation after updating and outstanding publication and adoption evidence. |
| [releases/v0.3.2.md](releases/v0.3.2.md) | record | v0.3.2 prerelease preparation notes: the desktop-app cleanup route, cloud builds, the `security-reviewer` seat on Opus and outstanding publication and adoption evidence. |
| [releases/v0.3.3.md](releases/v0.3.3.md) | record | v0.3.3 internal prerelease preparation notes: origin-bound cloud draft discovery and takeover, compatibility and outstanding publication and adoption evidence. |
| [releases/v0.3.4.md](releases/v0.3.4.md) | record | v0.3.4 internal prerelease preparation notes: readable chat approval, the run-log signal correction and outstanding validation, publication and adoption evidence. |
| [releases/v0.4.0.md](releases/v0.4.0.md) | record | v0.4.0 internal prerelease preparation notes: the Linear and Markdown trackers, the Markdown-to-GitHub board move, settings changes after install, cleanup and seat updates, and outstanding publication and adoption evidence. |
| [releases/v0.5.0.md](releases/v0.5.0.md) | record | v0.5.0 internal prerelease preparation notes: instruction references loaded when reached, the opt-in product manager run, the Markdown tracker manual and the shared test-scan fix, and outstanding publication and adoption evidence. |
| [releases/v0.5.1.md](releases/v0.5.1.md) | record | v0.5.1 internal prerelease preparation notes: the installer's retention of a prepared board configuration, and outstanding publication and adoption evidence. |
| [releases/v0.6.0.md](releases/v0.6.0.md) | record | v0.6.0 internal prerelease preparation notes: the Jira Cloud and Azure Boards trackers, Large File Storage uploads in the shared pre-push hook, the declined-direct-route profile fix and Passed/Failed/Untested summaries, and outstanding publication and adoption evidence. |
| [releases/v0.7.0.md](releases/v0.7.0.md) | record | v0.7.0 internal prerelease preparation notes: push-decision cards, owner holds, the generated-file overlap exception, cleanup retention rules and optional organisation issue types, and outstanding publication and adoption evidence. |
| [releases/v0.8.0.md](releases/v0.8.0.md) | record | v0.8.0 internal prerelease preparation notes: the Node 26.13.0 shared sweep, the Codex product-manager launcher and Mac Docker Desktop and bind-volume cleanup, and outstanding publication and adoption evidence. |
| [releases/v0.8.1.md](releases/v0.8.1.md) | record | v0.8.1 internal prerelease preparation notes: the board-add auto-add race fix, the inherited v0.8.0 limits and decisions, and outstanding publication and adoption evidence. |
| [releases/v0.9.0.md](releases/v0.9.0.md) | record | v0.9.0 internal prerelease preparation notes: approving cards in advance, desktop app runs, seat and review changes, the smaller `AGENTS.md` shared region, board command help, delivery and cleanup changes, the inherited v0.8.1 limits and decisions, and outstanding publication and adoption evidence. |
| [releases/v0.10.0.md](releases/v0.10.0.md) | record | v0.10.0 internal prerelease preparation notes: parallel pre-approved builds, fetched-main opt-in enforcement, run-test isolation, board recovery, plan review and model routing, guarded helper discovery, and outstanding publication and adoption evidence. |
| [releases/v0.11.0.md](releases/v0.11.0.md) | record | v0.11.0 internal prerelease preparation notes: whole-job Linux background Codex sessions, pre-approved scheduling without a fixed ceiling, the native Codex app route, job-local reviews, receipt retention at closeout, and outstanding publication and adoption evidence. |
| [releases/v0.11.1.md](releases/v0.11.1.md) | record | v0.11.1 internal prerelease preparation notes: the Codex security reviewer's default effort, worktree guidance for jobs, the cumulative v0.11.0 workflow, and outstanding publication and adoption evidence. |
| [releases/v0.12.0.md](releases/v0.12.0.md) | record | v0.12.0 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.12.1.md](releases/v0.12.1.md) | record | v0.12.1 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.13.0.md](releases/v0.13.0.md) | record | v0.13.0 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.13.1.md](releases/v0.13.1.md) | record | v0.13.1 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.13.2.md](releases/v0.13.2.md) | record | v0.13.2 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.14.0.md](releases/v0.14.0.md) | record | v0.14.0 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.14.1.md](releases/v0.14.1.md) | record | v0.14.1 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.15.0.md](releases/v0.15.0.md) | record | v0.15.0 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.15.1.md](releases/v0.15.1.md) | record | v0.15.1 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.15.2.md](releases/v0.15.2.md) | record | v0.15.2 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.15.3.md](releases/v0.15.3.md) | record | v0.15.3 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.16.0.md](releases/v0.16.0.md) | record | v0.16.0 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.16.1.md](releases/v0.16.1.md) | record | v0.16.1 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.17.0.md](releases/v0.17.0.md) | record | v0.17.0 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.17.1.md](releases/v0.17.1.md) | record | v0.17.1 release preparation notes and outstanding publication and adoption evidence. |
| [releases/v0.18.0.md](releases/v0.18.0.md) | record | v0.18.0 release preparation notes and outstanding publication and adoption evidence. |
| [ISSUE-TRACKER.md](ISSUE-TRACKER.md) | instruction | The tracker, triage and wayfinding vocabulary the vendored intake skills expect: how an issue, a map and its tickets land on the board, and the entry the weekly retro reads before it files a proposal. |
| [MARKDOWN-CARDS.md](MARKDOWN-CARDS.md) | instruction | The manual for cards kept as Markdown files, for one person working alone: the card format, the stored, published and shown states, and what each card step becomes in place of its GitHub step. |
| [LINEAR-CARDS.md](LINEAR-CARDS.md) | instruction | The manual for cards kept as the issues of a Linear team: the team and key setup, the pull request automation, and what each card step becomes in place of its GitHub step. |
| [JIRA-CARDS.md](JIRA-CARDS.md) | instruction | Jira Cloud project setup, private credentials, native card commands and the substitutions for claims, reviews and explicit closeout. |
| [AZURE-CARDS.md](AZURE-CARDS.md) | instruction | Existing Azure Boards project setup, private Entra/PAT credentials, native card commands, complete claim evidence and GitHub delivery with explicit closeout. |
| [DOC-SWEEP.md](DOC-SWEEP.md) | instruction | The manual for bounded documentation repairs and qualified findings-only source issues. Whether the routine is scheduled is for the documentation routines row of the Conventions table in `.agents/REPOSITORY.md` to say. |
| [SWEEP-TRIAGE.md](SWEEP-TRIAGE.md) | instruction | The manual for next-day repair/finding-source selection, verdicts and task reuse. Whether the routine is scheduled is for the documentation routines row of the Conventions table in `.agents/REPOSITORY.md` to say. |
| [WEEKLY-RETRO.md](WEEKLY-RETRO.md) | instruction | The manual the weekly retro follows. Whether the routine is scheduled is for the documentation routines row of the Conventions table in `.agents/REPOSITORY.md` to say. |
| [EXTRACTION-RECORD.md](EXTRACTION-RECORD.md) | record | How Fabraik was extracted, what happened to the captured sources, how the profile was set up, the limits of the setup evidence, and where the working standards live. |
| [.githooks/README.md](../.githooks/README.md) | explanation | The committed Git hooks that check commits, merges and pushes before they leave your machine, how to turn them on, and what the main-branch gate may rely on. |
| [docs-site/fabraik-reference/what-ships.mdx](../docs-site/fabraik-reference/what-ships.mdx) | explanation | Every shared file an install can write, grouped by the runtime that receives it. |
| [docs-site/fabraik-reference/seat-models.mdx](../docs-site/fabraik-reference/seat-models.mdx) | explanation | The model, effort and turn-limit settings each seat file holds. |
| [docs-site/fabraik-reference/settings-keys.mdx](../docs-site/fabraik-reference/settings-keys.mdx) | explanation | The keys a repository's settings file may hold. |

## Where to go next

- [The software factory](../workflow/AI-WORKFLOW.md), the guide's front page, explains how the workflow fits together.
- [Ship your first Fabraik card](GETTING-STARTED.md) installs Fabraik in a new repository and ships its first card.
- [The glossary](../GLOSSARY.md) defines the terms these documents use.
