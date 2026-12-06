---
name: greptile
description: Run the Greptile review of an open draft pull request, from reading the shared allowance and requesting the review to settling each finding or recording the attempt as unavailable. Use only when the resume skill's deliver step sends a sign-off tier change here.
---

# greptile

The `resume` skill owns when this review runs: its section 6 names the one tier that requests it, and its section 8
places it between opening the draft pull request and marking it ready, and says when a rebase or a continuous
integration repair returns here. This skill owns how an attempt is made and settled, whether a recorded attempt still
stands after a rebase, and the pool it is metered from. It runs as step 2 of that section 8, on the open draft.

## Owner-directed skip

When the owner expressly skips Greptile for work eligible for the
[sign-off fallback](../resume/references/review-routes.md#sign-off-fallback-with-an-owner-skip), record the actual
instruction in the job worklog, received from the owner directly or through the authorized coordinator. Record
which work and head or permitted carry the instruction covers. While the decision covers delivery, omit the allowance
read and the request and use the fallback's visible skip declaration in the saved write-up and published body. Keep
any open attempts and findings subject to their ordinary settlement rules. A skip supplies no external review round
or verdict.

Revalidate the instruction and its scope before ready and again before submitting the merge, and whenever a rebase or
repair changes the head. A clean rebase carries the decision only when the recorded scope covers the new head and the
applicable review-carry checks pass. If the scope has expired, follow the external-review route below or obtain a fresh
scoped decision. If the underlying decision or its scope cannot be established, stop relying on the skip so delivery
cannot proceed on unverified owner authority.

## Read the allowance

First pin one fetched-`main` commit, `git rev-parse --verify origin/main^{commit}`, or at a rebase the `main` commit that rebase used, and read `externalReviewUnavailable` there: `git ls-tree --full-tree --name-only <commit> -- .agents/factory-settings.json`, then, only where that lists the file, `git show <commit>:.agents/factory-settings.json`. The setting is on where the key holds `true`, or a date written `YYYY-MM-DD` later than today's date in UTC (`date -u +%F`). It is off where the file or the key is absent, or the date is today or earlier, and then the allowance is read as below. Any other value, a failed command or a file that is not one JSON object leaves it unknown, which is never on: read the allowance as below and name what the commands printed in the job's report. While it is on, skip the read and the request, ask the owner nothing about the allowance, and record the attempt as `UNAVAILABLE` with one line in the pull request body, naming the pinned commit in full:
`Greptile allowance: unavailable, set by externalReviewUnavailable <value> on main <commit>, for head <sha>`.

Open the [Greptile dashboard](https://app.greptile.com/) in the signed-in built-in browser. Greptile is metered from
one pool shared by every adopter. Use **Switch organization** in the workspace menu if needed, confirm which
organisation owns the shared pool, and open **Settings → Billing** there. Read usage only for that organisation.

Read the current period and the amount used out of the limit in the plan's unit, such as credits. Record exhaustion
only when confirmed usage has reached the limit. A failed read, login redirect or different workspace leaves the
allowance unknown. If you cannot confirm the workspace, its Billing page, the amount or the current period, ask the
owner for the current allowance and its period. Request a review only after the page or the owner confirms that
allowance remains. Confirmed exhaustion is the `UNAVAILABLE` evidence below and skips the request.

Greptile account figures are private: the amount used, the limit, the plan and any balance stay out of the pull request
body, its comments, commit messages and every other published text. The pull request body records only the read's
outcome, `available` or `exhausted`, its observation source, the billing page or the owner in chat, its time, and the
head the request would cover, as one line:
`Greptile allowance: available, read from the billing page at 2026-10-19T19:05Z, for head <sha>`.

## Request the review

Then read the open draft's `headRefOid` and request the final review once for that commit:
`gh pr comment <pr> --body "@greptileai review this draft"`. Record the request URL, time and exact head in the
pull request body. `.greptile/config.json` disables automatic reviews; labels are metadata.

## Read the result

`COMPLETE` requires Greptile's completed review for that exact head, its summary, and disposition of every finding. Read
its check status, the summary's last-reviewed commit, pull-request reviews and inline threads: a summary can precede
findings. Greptile's summary is a `greptile-apps[bot]` comment whose footer names the exact requested head as
`Last reviewed commit`, and the `Greptile Review` check turning green is a second signal; its heading is an image, so a
watcher keys on that footer, never on heading text.

## Settle the findings

Settle a true finding inside a released shared file as `resume` section 6 says under **Repair**, replying to an
upstream finding with its card's link and resolving its thread. Fix other true findings, complete focused tests and
the applicable scoped local repair review before pushing, reply with the
fix commit, resolve the thread, take a true finding whose every fix costs more than it is worth to the owner as `resume`
section 6 says, and dismiss false findings with evidence. Update the review line's Greptile fields after each Greptile
review. A pull request Greptile never reviewed records `greptile_rounds=0`, including when an owner-directed skip
leaves it with no completed review. For the new head, request
`@greptileai review this draft again: <what changed> in <commit>`. A re-review can edit the existing summary and raise
its `Reviews (N)` footer; check the reviewed commit, not just the count or a new comment.

## An unavailable attempt

`UNAVAILABLE` requires, reported in the pull-request body, either the allowance line above reading `exhausted` or `unavailable, set by externalReviewUnavailable`, or the explicit request URL, head, observation time and provider-failure evidence. This best-effort exception permits CI after
all mandatory local evidence and finding dispositions pass. A filtered skip, missing response, or queued/running review
is unresolved: retain draft and report it for owner direction rather than declaring unavailability.

An attempt recorded under `externalReviewUnavailable` is settled only while that setting is still on. Wherever `resume` requires a settled attempt or asks whether a head needs one, before the draft is marked ready and whether or not the head moved, read it again as above at the `main` commit the latest rebase used and today's UTC date. Where it is still on but that commit or the head differs from the recorded line, record the line again naming both. Where it is off or unknown, the head needs an attempt: read the allowance as above.

## After a rebase

Repeat this skill only when the change requires Greptile and
`git range-diff <old-base>..<reviewed-head> <new-base>..<new-head>` shows any `!`, `<` or `>` row, where the bases are
the `main` commits the reviewed head and the new head sit on. A `!` from context drift alone still counts; it costs one
review attempt and never skips one. When every job commit lines up as `=`, the recorded `COMPLETE` attempt stands and
only CI reruns. The one exception is an attempt recorded under `externalReviewUnavailable`: whatever the range-diff
shows, it is settled again as "An unavailable attempt" says. Revalidate an [owner-directed skip](#owner-directed-skip)
after a head change even when every row is `=`.

## The shared pool

Greptile is metered from one pool shared by the canonical repository and every adopter: one
organisation, one developer seat, the credits its plan includes per billing period plus any overage a paid plan allows.
There is no per-repository split; the tiers ration the pool, every adopter spends from it, and once it is exhausted
every adopter records `UNAVAILABLE` until the period resets. So the shape of the rule is one shared policy, and a change
to it lands in every adopter: the two questions in `resume` section 6 choose the tier and line count never lowers it, a
skip is neither `UNAVAILABLE` nor a clean review, the allowance is read before a request, reviews are requested by hand,
and the sequence is draft → Greptile → ready → CI. Each repository sends only the changes its own Surfaces table puts at
the `sign-off` tier. CI enforces draft versus ready, not the earlier review; the session verifies that evidence before
marking ready. Provider references:
[manual-only configuration](https://www.greptile.com/docs/code-review/greptile-json-reference) and
[draft requests](https://www.greptile.com/docs/code-review/tips-recipes).
