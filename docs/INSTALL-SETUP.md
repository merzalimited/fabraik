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

To add a pack, copy only its page from the release; you do not run the installer again. Run the commands in the
Portable Operating System Interface (POSIX) shell, `sh`, that [Before you start](INSTALL-WORKFLOW.md#before-you-start)
requires; on native Windows that is Git Bash from Git for Windows, because Windows PowerShell does not pass the
quotation marks inside the step 3 command through to Node.js.

1. Take a copy of the release this repository has installed, as
   [The installed release baseline](INSTALL-CHECK.md#the-installed-release-baseline) identifies it, obtained as
   [Obtain the fixed distribution](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution) says. Where that release does
   not carry the pack, [update to the release](INSTALL-UPDATE.md) that does first.
2. Prove the copy is that release. `gh release verify <tag> --repo github.com/<canonical repository>`, with the
   repository `.agents/factory-manifest.json` names as `canonical`, must exit 0 and resolve the tag to the commit that
   `git --no-replace-objects -C "<copy>" rev-parse "<tag>^{commit}"` prints. Read the pack page and the gate helper
   from that commit with replacement objects turned off, as the commands in steps 3 and 5 do, never from the copy's
   working tree, which a local edit can change.
3. Copy the page by running this command from the repository root, with `{{FABRAIK_DISTRIBUTION}}` replaced by the
   copy's path, `{{RELEASE_COMMIT}}` by the commit step 2 printed and `{{PACK}}` by the pack's name. It reads the page
   first, so a failed read changes nothing. It then requires `docs` and any existing packs folder to be real folders,
   not links or files, creates the packs folder only where it is absent, and writes the page only where nothing at all
   stands at `docs/packs/{{PACK}}.md`.

   ```sh title="Terminal"
   node -e '
   const fs = require("node:fs");
   const [copy, commit, name] = process.argv.slice(1);
   const page = require("node:child_process").execFileSync("git",
     ["--no-replace-objects", "-C", copy, "show", commit + ":scripts/lib/init-packs/" + name + ".md"]);
   const packs = fs.lstatSync("docs/packs", { throwIfNoEntry: false });
   if (fs.lstatSync("docs").isDirectory() === false || (packs && packs.isDirectory() === false)) {
     throw new Error("docs and its packs folder must each be a real folder");
   }
   if (packs === undefined) fs.mkdirSync("docs/packs");
   fs.writeFileSync("docs/packs/" + name + ".md", page, { flag: "wx" });
   ' "{{FABRAIK_DISTRIBUTION}}" "{{RELEASE_COMMIT}}" "{{PACK}}"
   ```

   An error naming `EEXIST` means something already stands where the command meant to create the packs folder or the
   page: stop and find out what put it there rather than remove it. On any other error, fix the cause it names. Where
   `docs/packs/{{PACK}}.md` now exists, this run created it and the error cut it short, so delete it before you run
   the command again.
4. Add the pack's row to the table in `docs/README.md`, in the form
   [What it keeps](INSTALL-INIT-REFERENCE.md#what-it-keeps) gives for that pack.
5. Keep the page off the direct documentation route. Where you kept the default gate, compare your
   `scripts/lib/docs-route.mjs` with the release's helper, read with
   `git --no-replace-objects -C "<copy>" show "<commit>:scripts/lib/init-docs-route.mjs"`, which refuses the pack
   pages, and carry that refusal into yours, keeping any exclusions of your own. Where your repository keeps a custom
   gate, review its policy as [The documentation route](INSTALL-DOC-ROUTE.md) says and make it refuse
   `docs/packs/<name>.md`. The gate reads its policy on `main`, so the page leaves the direct route once that change
   merges.
6. Merge these changes through a pull request.

By default setup leaves the pack pages as init wrote them, and it applies no configuration; the
[setup skill](../.agents/skills/fabraik-setup/SKILL.md#1-explore-the-installed-documents-and-product) says when it
changes one. To use a pack's tool config block, apply it
to the product's own config files through an ordinary card.

## Next steps

- [Check an install](INSTALL-CHECK.md) explains each category of the report and each exit code.
- [Update to a named release](INSTALL-UPDATE.md) moves your install to a release you name.
