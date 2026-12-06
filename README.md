---
description: Fabraik is a workflow that AI agents follow to build and maintain software in a git repository. You make the decisions that matter, and the agents produce reviewed, tested code.
---

# Fabraik

Fabraik is a workflow that AI agents follow to build and maintain software in a git repository. It produces ordinary
source code with tests, history and reviewed pull requests, while you make the decisions that matter. This repository
authors the workflow's shared files and runs the workflow on itself.

## Start here

| Your goal | Start with |
|---|---|
| Learn how the workflow fits together, if you are new to it | [The software factory](workflow/AI-WORKFLOW.md), the guide's front page |
| Install the workflow for the first time and ship your first card | [Ship your first Fabraik card](docs/GETTING-STARTED.md) |
| Install the workflow in another repository | [Install the workflow](docs/INSTALL-WORKFLOW.md) |
| See whether an installed copy needs attention | [Check an install](docs/INSTALL-CHECK.md) |
| Move an installed copy to a named release | [Update to a named release](docs/INSTALL-UPDATE.md) |
| Contribute to Fabraik | [Work on this repository](#work-on-this-repository) |
| Find a manual, standard or record by name | [The document index](docs/README.md) |

When a public release is available, choose a tag from [Fabraik's public releases](https://github.com/merzalimited/fabraik/releases)
and follow [Install the workflow](docs/INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution). For a private release,
use the signed-in route in the same guide.

The root `LICENSE` gives the Apache License 2.0 terms for first-party Fabraik in the public distribution.
`COPYRIGHT` records Merza Limited's copyright. Bundled material keeps the licences and attribution listed in
`THIRD-PARTY-NOTICES.md`. Read all three files in your selected [release's tagged checkout](docs/INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution).
Private customer agreements are separate.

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
- **[The install guide](docs/INSTALL.md)** lists the pages that install, check and update a repository's copy of the
  workflow.
- **[`AGENTS.md`](AGENTS.md)** is the index every agent loads. It names the skill or manual that owns each rule.
- **[The repository profile](.agents/REPOSITORY.md)** records what is true of this repository alone.
- **[The coding standards](docs/CODING-STANDARDS.md), [testing strategy](docs/TESTING-STRATEGY.md) and
  [documentation standard](docs/DOCUMENTATION-STANDARD.md)** say how code, evidence and documents are written.
- **[The document index](docs/README.md)** lists every other manual and record, with one line on what each is for.
- **The Reference menu** on the site lists every file a repository receives, each seat's model and each settings
  key. The site reads each table from the file that defines it.

## Work on this repository

When the public repository opens, you can report a bug or propose a change through a
[GitHub issue](https://github.com/merzalimited/fabraik/issues) or submit a [pull request](https://github.com/merzalimited/fabraik/pulls).
Contributions need no separate contributor agreement.

To set up a checkout, run `npm ci`. It installs the dependencies and turns on the git hooks, as
[the git hooks manual](.githooks/README.md#activation) explains.

Maintainers author each shared file under `src/`, and a copy step installs it at the matching path outside `src/`.
[How shared files travel](workflow/AI-WORKFLOW-runtimes.md#how-shared-files-travel) explains that layout, and
[`AGENTS.md`](AGENTS.md#hard-constraints) holds its rules under "Hard constraints".

The documentation site renders each document from its file in the repository, so a page reads the same there and on
GitHub. To build and read it on your own machine, follow [Build and read](docs/HTML-RENDERING.md#build-and-read).
Approved readers open the site, hosted privately, at [fabraik-docs.pages.dev](https://fabraik-docs.pages.dev/).
[The access manual](docs/DOCS-ACCESS.md) owns reader access. Ask the site operator for the private hosting records
that document the observations.

## Where to go next

- [The software factory](workflow/AI-WORKFLOW.md) maps the owner's decisions beside the agents' work.
- [The life of one change](workflow/AI-WORKFLOW-job.md) follows one card from the owner's pick to a merged commit.
- [Ship your first Fabraik card](docs/GETTING-STARTED.md) takes a new repository from no workflow to an installed
  copy and one merged card.
