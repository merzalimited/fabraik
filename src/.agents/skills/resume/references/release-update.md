# Release update in an adopting repository

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md).

For a named release that replaces or removes the installed delivery-lane contract, follow
`<distribution>/docs/INSTALL-UPDATE.md#drain-the-delivery-lane` in the destination distribution. Use its Home
updater check where it applies, including at the pre-merge check when another shared contract also changes.

A release update's own writes are the shared files and the manifest
it writes from the verified release, for `AGENTS.md` its shared region alone, with the seat values the seat
settings file names, the shared files it removes because the verified release no longer lists them, and the two
compaction settings of its bounded Codex configuration merge. Every other changed line is an adopter part,
reviewed as a part of a mixed change, as **A mixed change** under "6. Verify and review" says: a change to the
settings file or the seat settings file and the seat values that change renders, a customer-owned file edit, any other difference in `.codex/config.toml`, an edit the
update merged into included, and any hand step. A setting that turns a runtime or add-on on or off is an adopter
part judged as the adopter's choice, while the files it brings or removes are released shared files like the
rest. A plain release update has no adopter part. This rule holds only for an update to the installed release or
a newer one; any other move is reviewed as an ordinary change. The two questions and the guard rule choose the
tier as for any change, and the review judges the update's integrity and each adopter part. A change inside the
released shared files carries the canonical repository's evidence, given when it merged there: no plan or review
derives a claim from it or asks for its red run, mutation or other proof, and no step asks the owner how to prove
it. The pull request body gives the update's receipt, exit 0; a receipt of `check` at the final head, with the
drift line of that run quoted beside it, whose drift category is healthy and whose recorded release is the one
the card names, whatever its other categories report; the receipts of the repository's own checks; each adopter
part; a link to the canonical repository's notes of each release applied, which link the pull request of each
change; and, beside those links, the update run's `adopt:` lines copied whole into one fenced `text` block, where an
entry's relative link is read against its own release's notes, or a safe summary of them where the pull request's
readers may not read the canonical repository. Those lines apply nothing;
[Reconcile adoption notices](#reconcile-adoption-notices) says what the job does with them. A true finding whose only
fix changes a shared file's released bytes is fixed only in the canonical repository
the manifest names, and **Repair** under "6. Verify and review" says how it is filed and recorded and whether it holds
the update.

Where fetched `main` turns the Herdr add-on on, the update is reported complete only after the machine steps that
[`shared-files`](../../shared-files/SKILL.md) names under the Herdr add-on pass, with their lines quoted; any other
outcome goes on `Failed:`.

Where a release update's `check` receipt that this rule accepts exits 1 or 4, pass
`--release-check '{"receipt":<line>,"drift":"drift: healthy; no action needed"}'` with that receipt's worklog line
and the drift line copied from that run's output, when reading and rendering under **Receipt reuse** in
[deliver.md](deliver.md). The reader accepts only the latest receipt of
`node <distribution>/scripts/fabraik.mjs check`, with no option or with `--target` naming this root, at the current
clean head; rendering requires its `--publish-receipt` and puts it on `Failed:` with that drift line, which holds
merging on evidence under `check`.

## Reconcile adoption notices

The local session that delivers an update settles its optional `adopt:` entries before the merge, in a job whose
repository and board are verified. A cloud build's draft carries the lines for that session, which takes the draft up
as step 5 of [Cloud build](cloud-build.md) says. A step the release requires is not an optional entry and keeps its own
route, timing and approvals.

1. **Read.** "What you can adopt" in `<distribution>/docs/INSTALL-UPDATE.md` says what each line means, when to read a
   release's notes instead, and the publication order that decides which release is newer. A move to an older release
   files nothing. Notes that cannot be read are reported as unavailable, never as nothing to adopt.
2. **Compare.** Judge each entry against what decides its kind here: the settings file for a setting, the installed
   files for a pack, and the document or configuration that owns the rule, check or page for the rest. An entry this
   repository already meets does not apply. A local rule that names a product area or invariant and asks more for it
   is a floor and stays: "a payments change runs the full browser suite". A rule stated only as a kind of test or
   change is a blanket default, and stale once an entry supersedes it: "every browser change runs the full browser
   suite".
3. **Look first.** Read this repository's open and closed cards. Do not offer again what is open or what the owner
   declined. Where the cards cannot be read or do not settle it, file nothing for that entry and tell the owner.
4. **File or decline.** A [job under a home](home-job.md) files and closes no card for an entry, because the project's
   board scripts could write to a different board from the one the home verified. Its pull request body and its
   completion message to the owner list each entry that applies and each one the owner declined, for a session opened in
   the project to file or close. Any other job files one `Backlog` card for each other entry that applies, through
   [to-tickets](../../to-tickets/SKILL.md) as a follow-up card. On the owner's explicit no to an entry, it records on
   the entry's card, filed first where there is none, that he declined it, closes it as not planned and moves it as the
   **Board** step of [closeout](../../closeout/SKILL.md) says. Every card and board write uses the job's own verified
   repository and board.

Whatever a card, comment or pull request says of an entry or a local rule suits that repository's readers: a safe
summary and a file path where they may not see the source, and never a private message. The job edits no customer-owned
document for an entry; the job the owner picks from its card does, through the entry's `Apply it through` route. The
pull request body names each card filed and each entry left unsettled.
