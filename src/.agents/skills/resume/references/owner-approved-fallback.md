# Owner-approved primary fallback

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md). It holds the steps of the
[owner-approved primary fallback](review-routes.md#owner-approved-primary-fallback) of
[review-routes.md](review-routes.md).

Use this on the already-authorized dual-runtime route when the primary `reviewer` cannot review for a cause the
fallbacks of review-routes.md do not cover, such as a pre-launch check that refuses a change to the reviewer's own hook
files, and diagnosis and a rerun leave that cause standing. A cause the job can repair, a capped pass or an unwelcome
finding is not one.

1. **Decide who approves the stand-in.** One of two authorities applies, and the job never mixes them.
   - **Standing approval** applies only outside a Home job, whose review runner compares the Home's own charter, so
     the product's charter change cannot cause the refusal. It applies only where all of these hold:
     - (a) The governing policy, this repository's fetched `main`, holds `"autoReviewFallback": true`, with
       `crossFamilyReview: true` and both runtimes. Read it in the integration checkout with the commands of the
       [reviewer preflight](reviewer-preflight.md) and pin its commit. A read the preflight cannot settle stops as the
       preflight says.
     - (b) The review tier is `code`.
     - (c) The refusal is a confirmed reviewer-charter update: the Codex primary's runner refused with "the installed
       integration hook or reviewer charter differs or cannot be read", diagnosis and a rerun leave it standing, and
       `git diff --name-only $(git merge-base origin/main HEAD) HEAD` lists `.codex/agents/reviewer.toml` and lists
       neither `.codex/hooks.json` nor any path under `.codex/hooks/`. The refusal must come from the charter
       comparison, not the hook check the runner makes first: `.codex/hooks.json` is a regular file whose resolved path
       is its own in both checkouts, with no link anywhere on that path (`test -f`, and `realpath` printing the same
       path), and is byte-identical in the integration checkout, the job checkout and the integration checkout's `HEAD`
       (`cmp` of the two files, and `git -C <integration checkout> show HEAD:.codex/hooks.json`), and `cmp` finds
       `.codex/agents/reviewer.toml` differing between the integration checkout and the job checkout. A coordinated job
       never meets this condition: its review takes the charter from its verified workflow snapshot, so a changed charter
       refuses nothing, and the owner's per-job question applies to any refusal.
   - **The owner's per-job question** applies otherwise: a Home job, every other or ambiguous refusal, any hook change,
     the `sign-off` tier, and a setting that is off or absent. Unless the owner already approved this stand-in in the
     job's chat, ask through the job's native question, as an ordinary question, headed `Owner` in a coordinated job,
     and never a Class-B checkpoint. Name the card, the refusal and its evidence, the stand-in, whether a supplemental
     pass runs, and that after a yes the work continues on its normal merge route. Only the owner's own yes approves
     it. That yes covers every later pass of this job with the same cause and stand-in; another cause or stand-in asks
     again. It approves no merge, deferral or other hold.

   `plan-reviewer`, `security-reviewer` and the outage fallbacks keep their own routes; an evidenced quota, login or
   service outage never asks.
2. **Give the stand-in the authority.** In the private, ignored `.claude/worklog/<branch>-owner-approval.md`, write a
   redacted record. For the owner's question: the refusal, the proposal as the owner saw it, his actual answer quoted,
   and the instruction to confirm that the answer is a yes covering this seat and cause and to report a finding where
   it is not. For standing approval: the pinned commit, the `autoReviewFallback`, `crossFamilyReview` and `runtimes`
   values quoted from that commit, the refusal and its evidence, the diff path list, and the instruction to confirm,
   with the reviewer preflight's commands in the integration checkout, that the pinned commit equals
   `refs/remotes/origin/main^{commit}` and that `.agents/factory-settings.json` there is a regular file before reading
   the values with `git show <commit>:.agents/factory-settings.json`, to run the same `git diff` and the hook and
   charter comparison of 1(c), and to report a finding where any does not hold. Every stand-in pass gets the record
   before it starts: through the review runner's `--context` file, after any original context, or whole in the frozen
   prompt or child assignment of a native or manual pass. It carries no review finding and is never published.
3. **Run the stand-in.** It is the seat the matching section of review-routes.md names:
   [Claude Code](review-routes.md#claude-code-primary-fallback) for Codex,
   [Codex](review-routes.md#codex-primary-fallback) for Claude Code, or
   [Antigravity](review-routes.md#antigravity-claude-fallback) for Claude Code where fetched `main` settings name its
   model. Every rule of that section applies except its outage condition and cause. Like them it needs one valid
   primary: keep a valid supplemental result, which never replaces the primary, and a missing one holds nothing and
   needs no declaration. On the normal paired route, where the primary completed, a missing supplemental pass still
   holds `check`.
4. **Declare it.** Write that section's declaration line with `cause=owner-approved` for the owner's question, or
   `cause=setting-approved` for standing approval, and an observation naming the refusal and the approval, such as
   `evidence=Codex refused the changed reviewer charter before launch; autoReviewFallback on the governing main
   approved this stand-in.` Never write an outage cause for it or leave the line out. Either way, Review findings names
   the stand-in's seat, runtime and model. Put the rest of the record of how the review ran in Review findings, not
   under `## Not done`, where it would hold `beyond-card`.

The job never adds `show-me-first` because this fallback ran. The classifier validates only the line's shape and, for
`setting-approved`, the setting, the `code` tier, a Claude Code stand-in for Codex and no Home job; the stand-in
verifies the refusal and the approval from the record.
