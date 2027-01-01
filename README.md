---
description: Fabraik is a workflow that AI agents follow to build and maintain software in a git repository. You make the decisions that matter, and the agents produce reviewed, tested code.
---

# Fabraik

Fabraik is a workflow that AI coding agents follow to build and maintain software in a git repository. You make the
decisions that matter in plain English, and the agents deliver reviewed, tested pull requests.

With Fabraik you get:

- **Guarded jobs in Claude Code and Codex.** Each card runs in its own git worktree with hooks, branch rulesets and
  logged test receipts.
- **Independent review and repair budgets.** Turn on cross-family review (`"crossFamilyReview": true`), pick the lighter
  `"personal-tool"` security profile for single-owner tools, and stop non-converging review loops early.
- **Optional multi-project coordination.** Run several repositories from one private Home with Herdr, the Queue panel,
  Linux or macOS worker machines, and an optional Chief advisor tab.

![Fabraik Governed Software Factory Architecture showing six layers: Idea to Sliced Backlog, Multi-Project Home and Control Tower, Isolated Job Execution and Named Seats, Independent Review Evidence and Repair Stop, Human Governance Hard Guards and Chief Delegation, and Delivery Closeout and Release Lifecycle](docs/media/fabraik-architecture.png)

*Fabraik moves work from a rough idea to a merged release across six layers: sliced planning, Home coordination, isolated worktrees with named seats, independent cross-model review, hard human governance locks, and automated closeout.*

## Start here

| Your goal | Start with |
|---|---|
| Learn how the workflow fits together | [The software factory](workflow/AI-WORKFLOW.md), the guide's front page |
| Install Fabraik for the first time and ship one card | [Ship your first Fabraik card](docs/GETTING-STARTED.md) |
| Install Fabraik in another repository or set up a Home | [Install the workflow](docs/INSTALL-WORKFLOW.md) |
| Run several projects from a Home with the Queue panel | [The queue panel](docs/QUEUE-PANEL.md) |
| Add an optional Chief advisor and delegation to a Home | [Add a Home Chief advisor](docs/INSTALL-HOME-CHIEF.md) |
| See whether an installed copy needs attention | [Check an install](docs/INSTALL-CHECK.md) |
| Move an installed copy to a named release | [Update to a named release](docs/INSTALL-UPDATE.md) |
| Contribute to Fabraik | [Work on this repository](#work-on-this-repository) |
| Find a manual, standard or record by name | [The document index](docs/README.md) |

Pick a release tag from [Fabraik's public releases](https://github.com/merzalimited/fabraik/releases) and follow
[Install the workflow](docs/INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution). For a private release, follow the
signed-in route in that same guide.

When you coordinate multiple repositories from a Home, the Queue panel puts waiting decisions, plain-English recommendations and logged test proof side by side:

![Fabraik Queue Decisions view showing two projects in the waiting rail on the left, a plain-English decision card with recommendation and answer box in the center, and logged test receipts in the Proof Viewer on the right](docs/media/queue-decisions.png)

## What these pages assume

The pages assume you know what a git repository, a branch and a pull request are. They also assume you have given a
task to an AI coding agent, such as Claude Code or Codex.

- If git and GitHub are unfamiliar, start with GitHub's
  [Hello World tutorial](https://docs.github.com/en/get-started/start-your-journey/hello-world).
- If you have not used a coding agent, read the [Claude Code overview](https://code.claude.com/docs/en/overview) or
  the [Codex documentation](https://developers.openai.com/codex).
- For a term Fabraik gives its own meaning, such as shared file or manifest, read [the glossary](GLOSSARY.md).

## What the documentation holds

- **[The workflow guide](workflow/AI-WORKFLOW.md)** explains how the workflow works and why, across a front page and six
  topic pages.
- **[The install guide](docs/INSTALL.md)** routes you to every install, check, update and worker-machine page.
- **[The queue panel](docs/QUEUE-PANEL.md)** and **[Add a Home Chief advisor](docs/INSTALL-HOME-CHIEF.md)** cover
  multi-project Herdr Homes, decision cards and bounded Chief delegation.
- **[`AGENTS.md`](AGENTS.md)** is the index every agent loads. It names the skill or manual that owns each rule.
- **[The repository profile](.agents/REPOSITORY.md)** records what is true of this repository alone.
- **[The coding standards](docs/CODING-STANDARDS.md), [testing strategy](docs/TESTING-STRATEGY.md) and
  [documentation standard](src/docs/DOCUMENTATION-STANDARD.md)** say how code, evidence and documents are written.
- **[The document index](docs/README.md)** lists every other manual and record, with one line on what each is for.
- **[The hosted reference tables](https://fabraik-docs.pages.dev/)** list every installed file, seat model and settings
  key, generated directly from source. On GitHub, read [the settings reference](docs/INSTALL-SETTINGS-REFERENCE.md) and
  [the init reference](docs/INSTALL-INIT-REFERENCE.md).

## Work on this repository

Report a bug or propose a change through a
[GitHub issue](https://github.com/merzalimited/fabraik/issues), or submit a
[pull request](https://github.com/merzalimited/fabraik/pulls). Contributions need no separate contributor agreement.

To set up a checkout, run `npm ci`. It installs the dependencies and turns on the git hooks, as
[the git hooks manual](src/.githooks/README.md#activation) explains.

Maintainers edit shared workflow files only under `src/`. The build composes the installed layout from `src/` and keeps
only ten pointer files at the repository root. See
[How shared files travel](workflow/AI-WORKFLOW-runtimes.md#how-shared-files-travel) and
[Hard constraints](AGENTS.md#hard-constraints).

Every Markdown document in this repository reads directly on GitHub. To build the documentation site locally, follow
[Build and read](docs/HTML-RENDERING.md#build-and-read). The public site at
[fabraik-docs.pages.dev](https://fabraik-docs.pages.dev/) publishes automatically from `main`, as
[Publish and verify an update](docs/HTML-RENDERING.md#publish-and-verify-an-update) says.

## Licence

The root `LICENSE` gives the Apache License 2.0 terms for first-party Fabraik in the public distribution, and
`COPYRIGHT` records Merza Limited's copyright. Bundled material keeps the licences and attribution listed in
`THIRD-PARTY-NOTICES.md`. Read all three files in your selected
[release's tagged checkout](docs/INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution). Private customer agreements are
separate.

## Where to go next

- [The software factory](workflow/AI-WORKFLOW.md) maps the owner's decisions beside the agents' work.
- [The life of one change](workflow/AI-WORKFLOW-job.md) follows one card from the owner's pick to a merged commit.
- [Ship your first Fabraik card](docs/GETTING-STARTED.md) takes a new repository from no workflow to an installed
  copy and one merged card.
