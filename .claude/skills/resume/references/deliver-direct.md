# Direct route push

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md). It holds the push of [the direct route](deliver.md#the-direct-route), read once a change
qualifies; a bold rule name in it names a rule of [deliver.md](deliver.md) or of a file deliver.md points to.

**Push.** A
Codex Herdr job uses its [checked squash push](#deliver-directly-to-main). Other sessions push with
`git push origin HEAD:main`. In both cases the pre-push hook uses the gate on remote `main` and refuses an
ineligible change. Keep a coordinated job's reservation while its standalone push command runs, then release it
when the tool finishes. A direct push has no pull request status. Skip the draft, external review, ready, auto-merge
and merge-watch steps and run `closeout` on success.

**After a refusal.** A refusal from the gate or the direct push guard means the pull
request route. After a refused push, which released a coordinated job's holder when the push tool finished, the session
confirms that `git rev-parse HEAD^{tree}` still prints what
`git rev-parse <head>^{tree}` prints and returns its branch to the version it showed with `git reset --soft <head>`, so
the pull request publishes the head the saved write-up and any owner answer name; where the two differ it stops, and the
work is saved and shown again as a new version. A coordinated job whose preflight refused before any squash restores
nothing and releases its holder. Either way it then prepares that route's draft, settles the review that route needs and
reserves again as **Reserve for the final rebase** in [deliver-reserve.md](deliver-reserve.md) says.

**The Claude Code Herdr push guard.** For a Claude Code job that a Herdr coordinator started, the guard
admits `git push origin HEAD:main` only where HEAD is one commit whose parent is the fetched `origin/main`, an ancestor
of `<head>`, and whose tree is `<head>`'s, `<head>` being what `ORIG_HEAD` names after the squash's `git reset --soft`,
so nothing that moves `ORIG_HEAD` or fetches `main` again runs between the squash and the push; only where
`core.hooksPath` is `.githooks`, HEAD's `.githooks` is fetched `main`'s and the working tree's `.githooks` has no
uncommitted change and the session user may execute its `pre-push`, so the pre-push hook that judges the push is the
remote `main`'s, and no ref named `ORIG_HEAD` exists; and only where the card carries no `show-me-first` marker and
the saved write-up at `<head>` names `<head>` on its `Reviewed commit:` line.

## Deliver directly to main

Holding the reservation, past the final rebase of step 1 of [the merge route](herdr-job.md#the-merge-route), use the [direct-route
preflight and squash recipe](deliver.md#delivery) with the checked pre-squash head, tree and fetched base that rebase
left. Once the card is clear of the marker, squash it. With replacement refs disabled
for the Git reads, check that the squash has the same tree and one parent equal to the fetched base. Check that
the base is an ancestor of the pre-squash head and that the unambiguous `ORIG_HEAD` names that head. Keep
`ORIG_HEAD` and fetched main pinned between the squash and push so the guard can check the approved version.

Run the standalone `git push --no-follow-tags origin <squash>^{object}:refs/heads/main` with the full lowercase
hexadecimal squash ID (40 characters, or 64 in a SHA-256 repository). The `^{object}` suffix selects the object even
if a ref has the same name, and `--no-follow-tags` prevents configured tag following from adding refs to the push.
Release the reservation when the push tool finishes. On success, run `closeout`.

If the preflight refuses before the squash, nothing is restored and the reservation is released. If the push fails after
the squash, use **After a refusal** above to verify and restore the checked pre-squash version. Either way, then prepare the
pull request route and its review before reserving again.
