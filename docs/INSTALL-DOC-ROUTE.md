---
description: The documentation route is a local gate that lets a documentation-only change reach `main` by a direct push, without a pull request. It matters when you answer the documentation-gate question at install and before you rely on a direct push.
---

# The documentation route

The documentation route is a local gate that lets a documentation-only change reach `main` by a direct push, without a
pull request. It matters when you answer the documentation-gate question at install and before you rely on a direct
push.

A fresh install offers this gate for documentation-only pushes and settings saves to `main`. The gate, `scripts/gates/pre-push-main`, and its policy, `.agents/lane-policy.json`, belong to your project, not
the shared manifest, so a named-release update preserves them, and writes the policy only where it is absent; the
lane engine the gate runs is shared. Their actual presence and content determine the route. The
[`directDocs` answer](INSTALL-INIT-REFERENCE.md#the-questions) only decides whether init creates missing files.
Declining writes no gate and does not disable an existing gate. Init reports local installation separately from
`GitHub bypass readiness: unverified.` It checks or changes no GitHub bypass setting and runs no customer gate to
establish its behavior.

The default gate runs the shared [lane engine](../scripts/lane.mjs) with your policy. It admits a change whose every
part your policy's `direct` list names: Markdown and text under `docs/` or at the root `README.md` and `GLOSSARY.md`
that no instruction file reaches, through links, imports or path mentions, directly or through another; regular,
non-executable `png`, `jpg`, `jpeg`, `gif`, `webp` and `svg` files under `docs/`, each passing its format check, an SVG
only from a static allowlist; and a Tier 2 settings save equal to the full render. `pdf`, `mp4`, `mov`, `webm` and
every other file type go through a pull request, and so does a Herdr logo under `.agents/`. Instruction files are every
path with a dot-folder segment, every `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` or `SKILL.md`, `docs/TESTING-STRATEGY.md`,
every manifest-listed file, each path in the policy's `instructionRoots`, which init fills with `docs/LOCAL-CI.md` and
the standards paths your answers name, and every page they reach, a page a workflow names included; `docs/README.md`
rows of kind `explanation` or `record` are not followed. Path matching ignores letter case.

The gate checks every introduced commit against every parent, including merge parents, with rename detection
disabled. So a code change followed by a restoration, or code renamed into `docs/`, still requires a pull request. The
default requires a fast-forward with a documentation change or a Tier 2 settings save, a pushed tree that matches the
checked-out tree, and a clean tracked index and working tree. Invalid paths, unreadable manifests and failed Git reads
refuse the route, with a cause and advice to use a pull request. Seat edits outside a valid render, code, tests, hooks,
the gate, the engine and the policy require a pull request. This describes the generated customer default; a preserved custom gate has its own policy.

The pre-push hook evaluates the gate, the engine and the policy as they stand on the remote's `main`. So a branch cannot admit itself by changing
its own policy. The initial installation therefore merges through a pull request first, as
[After it runs](INSTALL-WORKFLOW.md#after-it-runs) says. A later customization adapts the policy
through a pull request, and keeps the wrapper's executable mode and guard outcomes. A custom instruction page nothing links from an instruction file needs an entry in
`instructionRoots`. A gate from an earlier release that runs `scripts/lib/docs-route.mjs` (git history) keeps that
helper's rules until one pull request replaces it with this release's starter gate, keeps `.agents/lane-policy.json`
with any path the old gate named added to its `instructionRoots`, and deletes the helper. A preserved gate's actual policy needs review before anyone relies on it.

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
GitHub does not enforce this gate's policy. The route still requires owner push authorisation. Where bypass permission
is absent or uncertain, the pull request route applies. Neither a successful init nor the installed manifest check
proves a customer gate's behavior or GitHub readiness, and `check` does not verify those either.

## Next steps

- [Install the workflow](INSTALL-WORKFLOW.md) is where you choose whether init installs the default gate.
- [Init command reference](INSTALL-INIT-REFERENCE.md#the-questions) gives the accepted `directDocs` answers.
