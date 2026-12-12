---
description: Confirm the safety floor that init's starter documents leave open, so your first product change starts from your project's own rules. Guided setup drafts each change and writes nothing until you confirm it.
---

# Complete the project documents

Confirm the safety floor that init's starter documents leave open, so your first product change starts from your
project's own rules. Guided setup drafts each change and writes nothing until you confirm it. Follow-up cards complete
the other starter documents afterwards.

## Propose a setup card

Start after you commit and merge the installation. If a setup card already exists and its approved criteria fit
[the floor](#confirm-the-floor), reuse it. Narrow a broad card first through the installed
[to-tickets skill](../.agents/skills/to-tickets/SKILL.md) approval, and record the follow-up cards. Otherwise, use
that skill to propose one. The card covers confirming the floor, the blockers on the follow-up cards and the actual
checker verification.

The floor is the small set of content a first product change needs: the test command, the product hard constraints,
the three gating rows of `AGENTS.md` (`sign-off`, `security review` and `hard to undo`), one evidence rule and the
observer for your first product change. Follow-up cards complete the remaining starter documents.

Until follow-up card [#291](https://github.com/merzalimited/fabraik/issues/291) lands, the guarantee that auto-merge
never silently runs against blank safety rows holds on this guided path only.

Confirm the proposal using the installed tracker convention and board configuration. Where the
configuration sets routing, confirm the routing too. If the convention is unsettled, the agent asks you to settle it. The skill then publishes and verifies
the issue and its board placement through its approval steps. It changes no board schema, labels or configuration.

## Start the setup job

Select that card through the installed [resume workflow](../.agents/skills/resume/SKILL.md) to start the setup job
worktree, or resume an existing setup job. Once the job starts, the session normally begins setup by itself and asks
its questions. If it has not started setup, invoke the setup skill from that worktree root:

- **Claude Code:** `/fabraik-setup`
- **Codex:** `$fabraik-setup`

If the install is unfinished or the job has not started, finish [the install](INSTALL-WORKFLOW.md) and the start-job
steps before editing.

## Confirm the floor

The installed [setup skill](../.agents/skills/fabraik-setup/SKILL.md) carries out init's printed fill-documents step.
It lists the pages that stay blank, asks you to name your first product change and reads only what the floor needs.
It shows one proposal with the actual drafts or exact diffs, their sources and its open questions, including the
`sign-off`, `security review` and `hard to undo` rows together, and you confirm everything once. A confirmation with
no changes edits nothing. A builder applies the floor in one commit only after you confirm every item, so your first
product card never runs against starter safety rows. The normal job workflow commits the edits on the setup job
branch. Setup grants no new publication authority.

If you installed without the workflow explanation guides, use [the shared instruction index](../AGENTS.md#sources-of-truth)
to find the rules while completing `docs/README.md`.

Setup preserves shared workflow bytes, existing customer content and standards pointers with their authorities. A
changed proposal needs confirmation again. Unanswered questions, a refusal or an interruption keep unfinished starter
text and leave a named list of what remains. A rerun while the setup card is open resumes the floor run, or
resumes at filing the follow-up cards once the floor commit exists. That resumed filing works from the record of the
cards you approved, which setup keeps, and checks each against your tracker: it finishes a card that exists but lacks
the setup blocker or its place in `Backlog`, creates only the cards that were never sent, and asks you about any card it
cannot identify, so no card is filed twice.

### Block the follow-up cards

After the floor commit, setup proposes these cards through to-tickets. Each carries the setup card as its open
blocker, in your tracker's native form. Every card with that blocker waits in `Backlog`, because a `Ready` card whose
blocker closes unmerged can start automatically:

- your first product card, with its observer in the acceptance criteria;
- one card for each starter page that stays blank;
- for a repository with a screen, one card for the verification skill and feature map.

Setup also offers the same blocker for each product card you already have, and a card that takes it moves from `Ready`
to `Backlog` first. Setup files no card without it.

A tracker frees a blocked card once its blocker closes as completed, whether or not anything merged; Linear also
frees it on canceled or duplicate. So the setup job reports, at closeout, whether `AGENTS.md` on fetched `main` holds
no `Starter:` clause in the starter line of "Hard constraints", the `security review` row and the `hard to undo` row.
Once that report confirms the floor is on `main`, name your first product card for `Ready` or pick it. If the setup card closes without merging, the
floor is absent and the blocked cards stay unpicked.

### Return later

A later run starts from a follow-up card's own job worktree and completes that card's documents. It first shows the
three gating rows and asks you to confirm them again. By default it proposes only the starter part of a section that
is still open. Where the sweep is on, the three documentation format pages are
among those documents. For a repository with a screen, setup also proposes the verification skill and feature map,
and drives every feature page once you confirm them. It also points out code checks your repository lacks, for you to
decide on. The [setup skill's proposal
step](../.agents/skills/fabraik-setup/SKILL.md#2-propose-and-confirm-substantive-documents) says what that list holds.
Pack pages are not starters: by default setup reads them and leaves them as they are.

## Confirm the result

After filing the follow-up cards and before delivery, setup runs the actual checker from your Fabraik distribution,
which need not be inside the customer repository. If the agent cannot find it, supply its location. The target is the active setup worktree root
that holds the edits. Replace `{{FABRAIK_DISTRIBUTION}}` with your distribution's path and
`{{SETUP_WORKTREE_ROOT}}` with that root. Keep the quotes, so a path that contains spaces works:

```sh title="Terminal"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" check --target "{{SETUP_WORKTREE_ROOT}}"
```

After the floor, `blanks` names each deferred starter page that still holds the marker. Check exits 1 when every
category is available and 4 when one is unavailable, and the floor alone does not make it 0. Once the follow-up
documents are complete, setup reports `blanks: healthy; no action needed` for the setup branch and worktree,
separately from the command's overall status. That line covers only the checked starter documents, never the feature
pages, whose completion the board tracks through the verification card. It does not describe the integration checkout
or `main` until the changes merge.

Without a known release baseline, check exits 4 even when every starter is complete.
[The installed release baseline](INSTALL-CHECK.md#the-installed-release-baseline) says how to supply it. Locate that
baseline before claiming full health.

When a document stays incomplete or verification fails, check the cause:

| What you see | What to do |
|---|---|
| A document left incomplete with its path, cause and remedy, because it is missing or unreadable, has malformed shared markers, an unsafe pointer target or a conflicting authority | Supply an accessible authority or settle the conflict, then review and confirm the revised proposal |
| The distribution or checker is inaccessible, so verification remains unavailable | Restore its location and rerun |

Setup changes documents, not labels, configuration, settings or guards. Readable, unmarked documents alone do not
prove meaningful instructions or a healthy installation.

## Add packs to an existing install

To add packs after the install, [update to the release](INSTALL-UPDATE.md) that carries them. Then run init again
with the answers your repository now holds, as [Add the gate after install](INSTALL-WORKFLOW.md#add-the-gate-after-install)
says, `"directDocs": false` included where you declined the default gate, and add the `packs` answer from
[the questions](INSTALL-INIT-REFERENCE.md#the-questions). The second run keeps your documents, writes the selected pack
pages, `docs/packs/<name>.md`, and names any index rows to add to `docs/README.md`.

If init refuses only because a carried lint file differs from the release, and refuses no pack page, copy each chosen
`scripts/lib/init-packs/<name>.md` from the verified release copy to `docs/packs/<name>.md`, where the page's folder is a
real folder, not a link, and nothing stands at the page. Then add the rows
[What it keeps](INSTALL-INIT-REFERENCE.md#what-it-keeps) lists that your index lacks.

Where you kept the default gate, compare your `scripts/lib/docs-route.mjs` with the release's
`scripts/lib/init-docs-route.mjs`, which refuses the pack pages on the direct route, and carry that refusal into yours
through a pull request, keeping any exclusions of your own. The gate reads the helper on `main`, so pack pages leave
the direct route once that change merges. Init names a differing helper when it finishes; this step applies after a
refused run too.

By default setup leaves the pack pages as init wrote them, and it applies no configuration; the
[setup skill](../.agents/skills/fabraik-setup/SKILL.md#1-explore-the-installed-documents-and-product) says when it
changes one. To use a pack's tool config block, apply it
to the product's own config files through an ordinary card.

## Next steps

- [Check an install](INSTALL-CHECK.md) explains each category of the report and each exit code.
- [Update to a named release](INSTALL-UPDATE.md) moves your install to a release you name.
