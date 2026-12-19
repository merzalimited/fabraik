# Plan review

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

## 4. Plan: the plan review

- The plan review runs the configured `plan-reviewer` of the other family: Claude-written plans go to Codex,
  Codex-written plans to Claude, through `cross-review` section 4. That pass waits on the cross-family authorization
  section 6 reads. When authorization is declined, the other family cannot be reached, a review fails or is capped, or
  the repository's settings file names one runtime, read [references/review-routes.md](review-routes.md)
  whole before the plan review runs again or another seat reviews the plan. In a cloud build, read "Reviews in a cloud
  build" in [references/cloud-build.md](cloud-build.md) before the plan review runs.

## Threat boundary and destructive automation

- **Threat boundary.** Every plan, the session's own short plan included, declares under the heading
  `Threat boundary` the actors it trusts, the adversaries it guards against and the authority each slice holds;
  commonly the owner's signed-in account and machine are trusted, and an untrusted product repository, accidental
  misconfiguration and an agent's own plain tool calls are the adversaries. Input validation and security findings are
  judged within it, and no boundary narrows a standing security guarantee in `AGENTS.md`. Ordinary diagnostics
  displayed only to the operator on the trusted machine, such as local file paths, local configuration values and raw
  tool error output known to hold no credential, are outside the secret-leak boundary and need no redaction. Output
  that may hold a credential stays withheld, and a copy that leaves that terminal, to GitHub, a review provider or
  elsewhere, follows its destination's rules.
- **Destructive automation.** New destructive automation, code that removes files, branches, worktrees, processes or
  records, whether it selects them or a caller names them, beyond what it created in the same run, always needs a card
  of its own and is never added to another card's plan or build, since it can remove what no review scoped it to. Its
  removal delegates to a native non-force primitive and keeps and reports any target it is unsure of, as closeout's
  plain `git worktree remove <exact-path>` of a verified helper does. A remedy that would need it names instead the
  smallest safe design that meets the card.
