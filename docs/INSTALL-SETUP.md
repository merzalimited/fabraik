---
description: Complete the starter documents that init wrote, so your sessions work from your project's own rules. Guided setup drafts each document and writes nothing until you confirm it.
---

# Complete the project documents

Complete the starter documents that init wrote, so your sessions work from your project's own rules. Guided setup
drafts each document and writes nothing until you confirm it.

## Propose a setup card

Start after you commit and merge the installation. If a setup card already exists, reuse it. Otherwise, use the
installed [to-tickets skill](../.agents/skills/to-tickets/SKILL.md) to propose one. The card covers completing the
starter documents and the actual checker verification. For a repository with a screen, it also covers generating
and driving its verification skill and feature map. There are seven starter documents, and with the documentation
sweep on, also the three documentation format pages.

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

## Confirm each document

The installed [setup skill](../.agents/skills/fabraik-setup/SKILL.md) carries out init's printed fill-documents step. It
explores your product and existing authorities. It proposes actual drafts or exact diffs for the seven project
documents, and for the three format pages with the documentation sweep on. It also points out code checks your
repository lacks, for you to decide on. The [setup skill's proposal
step](../.agents/skills/fabraik-setup/SKILL.md#2-propose-and-confirm-substantive-documents) says what that list holds.
It waits for your explicit confirmation before a builder writes each proposal. The normal job workflow commits confirmed
edits on the setup job branch. Setup grants no new publication authority. For a repository with a screen, setup also
proposes its verification skill and feature map, and drives every feature page once you confirm them.

If you installed without the workflow explanation guides, use [the shared instruction index](../AGENTS.md#sources-of-truth)
to find the rules while completing `docs/README.md`.

Setup preserves shared workflow bytes, existing customer content and standards pointers with their authorities. It
keeps the no-interface design page where that is true. An interface's design rules come from its actual styles and
components, with proposed policy choices shown for confirmation.

A changed proposal needs confirmation again. Partial confirmation completes only the approved content. Unanswered
questions, a refusal or an interruption keep unfinished markers and leave a named list of remaining sections. To
continue, invoke setup again.

## Confirm the result

After completion, setup runs the actual checker from your Fabraik distribution, which need not be inside the
customer repository. If the agent cannot find it, supply its location. The target is the active setup worktree root
that holds the edits. Replace `{{FABRAIK_DISTRIBUTION}}` with your distribution's path and
`{{SETUP_WORKTREE_ROOT}}` with that root. Keep the quotes, so a path that contains spaces works:

```sh title="Terminal"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" check --target "{{SETUP_WORKTREE_ROOT}}"
```

Setup reports `blanks: healthy; no action needed` for the setup branch and worktree, separately from the command's
overall status. That completion does not describe the integration checkout or `main` until the setup changes merge.

Without a known release baseline, check exits 4 even after all starters are complete.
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

Each pack's tool config blocks are applied during setup to the product's own config files.

## Next steps

- [Check an install](INSTALL-CHECK.md) explains each category of the report and each exit code.
- [Update to a named release](INSTALL-UPDATE.md) moves your install to a release you name.
