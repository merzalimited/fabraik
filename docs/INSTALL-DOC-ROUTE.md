---
description: The documentation route is a local gate that lets a documentation-only change reach `main` by a direct push, without a pull request. It matters when you answer the documentation-gate question at install and before you rely on a direct push.
---

# The documentation route

The documentation route is a local gate that lets a documentation-only change reach `main` by a direct push, without a
pull request. It matters when you answer the documentation-gate question at install and before you rely on a direct
push.

A fresh install offers this gate for documentation-only pushes and settings saves to `main`, except with Azure Boards, which requires the
pull request route. Its two files belong to your project, not the shared manifest, so a named-release update preserves
them. Their actual presence and content determine the route. The
[`directDocs` answer](INSTALL-INIT-REFERENCE.md#the-questions) only decides whether init creates missing files.
Declining writes neither file and does not disable an existing gate. Init reports local installation separately from
`GitHub bypass readiness: unverified.` It checks or changes no GitHub bypass setting and runs no customer gate to
establish its behavior.

The [default helper](../scripts/lib/init-docs-route.mjs) admits two kinds of path:

- the exact root paths `README.md` and `GLOSSARY.md`
- files under `docs/` with the extensions `md`, `txt`, `png`, `jpg`, `jpeg`, `gif`, `svg`, `webp`, `mp4`, `mov`,
  `webm` and `pdf`

It excludes every manifest-listed shared file and any `AGENTS.md` or `CLAUDE.md`. It also excludes the instruction
pages `docs/CODING-STANDARDS.md`, `docs/TESTING-STRATEGY.md`, `docs/DESIGN-SYSTEM.md`, `docs/ISSUE-TRACKER.md`,
`docs/DOC-SWEEP.md`, `docs/SWEEP-TRIAGE.md` and `docs/LOCAL-CI.md`, and every pack page, `docs/packs/<name>.md`. The
[generated wrapper](../scripts/lib/init-project-files.mjs) also passes each existing standards path named in your
answers as an exclusion. Instruction and shared-file exclusions ignore letter case. The default also admits a Tier 2 settings save equal to the
full render: a change to the settings file whose every changed setting is Tier 2, with every other changed path exactly
the seat files and manifest records that file renders.

The default checks every introduced commit against every parent, including merge parents, with rename detection
disabled. So a code change followed by a restoration, or code renamed into `docs/`, still requires a pull request. The
default requires a fast-forward with a documentation change or a Tier 2 settings save, a pushed tree that matches the
checked-out tree, and a clean tracked index and working tree. Invalid paths, unreadable manifests and failed Git reads
refuse the route, with a cause and advice to use a pull request. Seat edits outside a valid render, code, tests, hooks
and the gate or helper itself require a pull request. This describes the generated customer default; a preserved custom gate has its own policy.

The pre-push hook evaluates the gate and helper as they stand on the remote's `main`. So a branch cannot admit itself by changing
its own policy. The initial installation therefore merges through a pull request first, as
[After it runs](INSTALL-WORKFLOW.md#after-it-runs) says. A later customization adapts the wrapper and helper together
through a pull request, and keeps the wrapper's executable mode and guard outcomes. A custom instruction path added
later, including a standard moved after installation, needs an explicit exclusion; init does not discover these
automatically. A preserved gate's actual policy needs review before anyone relies on it.

## Add the gate after install

[Install the workflow](INSTALL-WORKFLOW.md#add-the-gate-after-install) gives the steps.

## GitHub permission and local limits

For this direct route to work, GitHub must permit the pushing identity to bypass the applicable requirements on
`main`. For a ruleset, **Always allow** permits direct pushes. **For pull requests only** requires a pull request even
for an actor on the bypass list, as
[GitHub's bypass permission reference](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository#granting-bypass-permissions-for-your-branch-or-tag-ruleset)
describes. Readiness needs a review of all applicable rules, with bypass identities kept under the owner's control.
With classic branch protection, a repository can also disable admin exemptions, so admin access alone does not
establish readiness. [GitHub's protected-branch reference](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
covers that case.

GitHub's bypass is broader than this local documentation policy. Skipping the hook bypasses its path restriction;
GitHub does not enforce this helper's allowlist. The route still requires owner push authorisation. Where bypass permission
is absent or uncertain, the pull request route applies. Neither a successful init nor the installed manifest check
proves a customer gate's behavior or GitHub readiness, and `check` does not verify those either.

## Next steps

- [Install the workflow](INSTALL-WORKFLOW.md) is where you choose whether init installs the default gate.
- [Init command reference](INSTALL-INIT-REFERENCE.md#the-questions) gives the accepted `directDocs` answers.
