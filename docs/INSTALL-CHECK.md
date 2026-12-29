---
description: "Check an installed repository to see what needs attention: blank starter pages, changed shared files, newer releases and the size of `AGENTS.md`. Check writes nothing."
---

# Check an install

Check an installed repository to see what needs attention: blank starter pages, changed shared files, newer releases
and the size of `AGENTS.md`. Check writes nothing. A repository set up as a [Home](INSTALL-INIT-REFERENCE.md#set-up-a-home)
holds no installed workflow; [Check a Home](#check-a-home) covers it.

```text title="Usage"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" check [--target "{{TARGET}}"] [--from "{{TAG}}"]
```

Replace `{{FABRAIK_DISTRIBUTION}}` with the path of your Fabraik distribution and `{{TARGET}}` with the installed
repository's root. `{{TAG}}` is the originally installed release, needed only where no record exists, as
[The installed release baseline](#the-installed-release-baseline) explains. For example:

```sh title="Terminal"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" check --target "{{TARGET}}"
```

For an installed workflow, check reports four categories, each as healthy, a finding or unavailable, and exits with
one of the codes in [Read the report](#read-the-report). A Fabraik Home, which holds a lock and no installed workflow,
is checked as [Check a Home](#check-a-home) says.

## Run the check

Check is noninteractive. The target must be a git-worktree root; `--target` defaults to the current directory. Run the
command from a Fabraik distribution containing its runtime modules; a source checkout is unnecessary. Check runs Git before it
reads the target, so where Git cannot be run, or its first call, the listing of the variables it reads, ends by a signal or fails to start, it logs `check unavailable: Git could not be run (<cause>); install Git, then check again` and exits 4.

Check reads the installed manifest’s canonical repository. Public release downloads are anonymous. Every release
load also verifies the attestation of the release and of its asset, so `gh` must be installed and signed in. A legacy
private baseline needs that signed-in `gh` to have repository read access too; a fine-grained token needs
**Contents: read** and **Attestations: read**. Check and update make no GitHub writes. [The protocol reference](INSTALL-RELEASE-REFERENCE.md) defines the proof and accepted payload.

Check does not execute or validate the customer-owned documentation gate, its helper or GitHub bypass readiness.
Review those separately under [the default route and its limits](INSTALL-DOC-ROUTE.md).

## The installed release baseline

An update must know which release supplied the installed shared bytes. A fresh install from a copy at a release tag
and a successful update each record `release: { "tag": ..., "id": ..., "assetId": ..., "digest": ... }` in
`.agents/factory-manifest.json`. Init writes the record only after it proves the copy equals that release. The record
identifies the canonical release and asset, and later runs check it against GitHub metadata. Seat rendering preserves
it.

Where no record exists, supply `--from "{{TAG}}"` with the release originally installed. That is an install from a copy
at no release tag, which init reports with a `Release record: none` line, or an older install. The command never
guesses the release from hashes. A supplied `--from` must agree with the record where one exists. A corrupt or
disagreeing record needs restoration, rather than a substitute baseline.

Without a trusted baseline, check reports release-relative drift and lag as unavailable, and update refuses without
writes. Identify the original release before proceeding.

## Read the report

Once check validates the target root of an installed workflow, the report covers all four categories independently. A healthy category says
that no action is needed. A finding names the evidence and remedy. An unavailable category names the missing
observation. The report goes to standard output, and only a usage error goes to standard error.

| Category | What check observes | Next action |
|---|---|---|
| `blanks` | The starter marker in `AGENTS.md`, the profile, glossary, tracker and three standards documents; also docs/THREAT-MODEL.md and each of the three format pages, where they exist; check also names missing or unreadable documents | Complete the repository-specific pages and remove `<!-- fabraik-starter:blank -->`; restore missing documents or accessible regular files |
| `drift` | Shared files, modes, manifest entries and rendered-seat witnesses compared with the trusted installed release and validated working settings. A file the index records with a mode other than `100644` or `100755` is a finding that reads `index mode <mode>`, such as `index mode 120000` | Review and restore the expected release bytes or manifest. For seat overrides, apply `node scripts/factory-sync.mjs --render` and check again. Without a trusted baseline, check labels local manifest-relative observations as such and reports release-relative drift as unavailable |
| `lag` | Eligible immutable published releases after the installed release, ordered by publication time then release identifier, including prereleases; check names the installed tag and the newest tag, printed after `latest` | Review the newer releases' decisions and choose an update tag. This is a publication count, not version arithmetic. Failed, malformed or incomplete reads, or an absent installed release, mean unavailable rather than zero; repair read access or the baseline and retry |
| `manual` | Root `AGENTS.md` bytes and shared-region bytes; actionable findings begin at 29492 root bytes (`near`) and intensify at 32768 or above (`at or above`). Both yield exit 1 when all categories are available | Shorten the root manual and link supporting documents. Check compares against Codex's default **combined** allowance of 32768 bytes; it proves neither the configured allowance nor the size of all loaded project instructions |

| Check exit for an installed workflow | Meaning |
|---|---|
| 0 | Check observes all four categories as healthy; lag may be a valid zero |
| 1 | Actionable findings, with every category available |
| 2 | Invalid command arguments |
| 4 | At least one category is unavailable, even if other categories also have findings |

## Check a Home

Check recognizes a Home by `fabraik-lock.json` in its `.agents` folder. Check makes no GitHub writes.
`--from` is a usage error here (exit 2). With a [Git lock](INSTALL-INIT-REFERENCE.md#home-lock-modes), check
exits 1 before checking the committed lock or contacting GitHub. This says nothing about the health of a
[workflow bundle](#workflow-bundle-verification). For live jobs, keep the Home's verified release lock.

In release mode, check judges the lock and cache against the attested release. It reads the lock committed
at `HEAD` through Git, leaving out the repository variables it inherits, and compares the parsed record with
the work-tree lock field by field, so it judges the lock a clone of the Home receives. Line endings a checkout converts
are no difference. It reads only the objects the clone holds, fetching nothing, and reads the lock's path literally
whatever pathspec preference Git's environment sets. Check needs Git 2.45 or later, the first Git that can refuse a fetch,
and an older Git is reported unavailable with `Git 2.45 or later is needed to read a Home without fetching`, whatever
the Home's configuration. A current branch whose ref names no commit is reported with `HEAD does not resolve to a commit`.

A target that holds both a lock and `.agents/factory-manifest.json` exits 1 with
`check refused: target holds both a Home lock and an installed manifest; keep only one of them`.

| Line | Exit |
|---|---|
| `lock: the Home uses a Git lock, so there is no release to check`, then `cache: not judged, because Git mode selects no release` | 1 |
| `lock: healthy; <tag> <digest>, attested commit <commit>` | 0 if the cache is also healthy |
| `lock: refused (<cause>); restore .agents/fabraik-lock.json from Git history`, then `cache: not judged, because the lock was refused` | 1 |
| `lock: refused (lock is not committed at HEAD); run fabraik init --home <tag> to commit it`, then `cache: not judged, because the lock was refused` | 1 |
| `lock: refused (the lock committed at HEAD is not a regular file); commit .agents/fabraik-lock.json as a regular file`, then `cache: not judged, because the lock was refused` | 1 |
| `lock: unavailable (<cause>); sign in to gh and restore read access, then check again`, then `cache: not judged, because the release could not be verified` | 4 |
| `lock: unavailable (<cause>); make the Home repository readable to Git, then check again`, then `cache: not judged, because the committed lock could not be read` | 4 |
| `cache: healthy; <folder> verified, <n> files read-only` | 0 if the lock is also healthy |
| `cache: "<path>" <cause>; remove the folder after making it writable, then run fabraik init --home <tag>`, one line for each difference | 1 |
| `cache: "<folder>" is a symlink, not a folder; replace it with a real folder, removing nothing through it, then run fabraik init --home <tag>` | 1 |
| `cache: <folder> is a link; remove the link itself, removing nothing through it, then run fabraik init --home <tag>` | 1 |
| `cache: absent at <folder>; run fabraik init --home <tag> to rebuild it` | 1 |
| `cache: unavailable (<cause>); put the cache location right and check again`, where the platform gives no cache location | 4 |

The cache is judged against the attested release, so a changed file, an extra or missing entry or a writable file or
folder is a finding. Changed content is listed before a mode difference, which only catches accidents. A link or file
at `fabraik` or `fabraik/releases` in the cache base is refused with its own line, which names it: replace it with a
real folder and remove nothing through it, since a removal acts on the folder a link points to. A file or folder check
cannot read is a finding with its cause. Where `.agents` is not a folder, check treats the target as an installed
workflow. Windows folders cannot be made
read-only and Windows keeps no executable bit, so neither is judged there.

## Workflow bundle verification

The [bundle materializer](INSTALL-INIT-REFERENCE.md#workflow-bundles) and
[launcher](INSTALL-INIT-REFERENCE.md#run-a-verified-command) verify bundles separately from `check`.
Release cache repair instructions apply only to the cache. Keep the [private stores](INSTALL-INIT-REFERENCE.md#bundle-identity-and-storage)
intact when investigating a failure.

For a missing folder, the materializer stages the bundle beside its destination. It checks the sealed
tree before and after running `scripts/coordinator.mjs` locally with no arguments and an empty environment. Within ten seconds
the command must exit 2 with empty standard output and one usage line on standard error starting with
`usage: node scripts/coordinator.mjs open --login`. This checks that the entrypoint and its imports load
without starting a job. The materializer then renames the directory into place. It records a new publication
only for a new key. Rebuilding a missing recorded folder requires the original metadata hash to match.

To reuse a recorded bundle, the materializer composes the expected metadata again and requires the ledger hash to match.
Verification checks the full identity, file hashes, exact names and modes, including unexpected directories.
It refuses links and files with multiple hard links. Files have mode `0444` or, for executables, `0555`.
Directories have mode `0555`. Windows checks read-only files but cannot enforce directory or executable modes.

| Symptom | What to do |
|---|---|
| Materialization or an unpinned launch reports a dirty Home or a mismatch with fetched `origin/main` | Save local work and use a clean Home on the reviewed `main` commit. For a pin or pinned run, check the [required inputs](INSTALL-INIT-REFERENCE.md#workflow-bundles) at the Home's fetched `origin/main` even if local files look correct |
| The launcher reports a failed Git fetch | Retry when connected. An unpinned Git run always fetches. Pinning or a pinned run can also need a fetch if the checked tip or the requested commit is missing locally. The launcher exits without running the requested command or switching to a cached version |
| The coordinator smoke check fails on a new Git tip | The launcher leaves the current bundle in place and stops before dispatch. If that bundle still verifies, the unpinned launcher suggests [`pin previous`](INSTALL-INIT-REFERENCE.md#roll-back-a-git-workflow). Check the commit it selects and repeat the command. Once the entrypoint is fixed upstream, run `resume` and retry while connected |
| No verified proper ancestor is available | Check the publication ledger and the checked Fabraik tip. If the earlier folder is absent, pin its full ancestor commit explicitly to rebuild it from retained objects. Reconnect if the commit must be fetched |
| The launcher refuses a pin or tip record | Check the reported file, ownership, permissions and full commit against a trusted copy. Restore a damaged record before retrying. Even `resume` validates the pin before clearing it |
| The launcher reports that selection changed during preparation | Check the pin, the checked tip and the Home's fetched `origin/main` again before retrying. Another operation changed one of them |
| Release proof, Git object checks or bundle materialization fail | Correct the reported access, source or entrypoint error and retry. The materializer names a previous bundle only if it still verifies. The caller receives an error even then |
| An interrupted publication or collection leaves a folder under its bundle key with no ledger entry | Retry materialization for the same key. The materializer verifies the folder in place against the expected bundle, runs the coordinator smoke check and verifies the folder again. It records the key only if all three checks pass |
| The current bundle is damaged | Preserve the folder for inspection. The materializer cannot offer it as a fallback. With a valid ledger, it can publish a verified bundle under a different key without overwriting the damaged folder |
| A publication collides, the ledger differs or the inventory fails verification | Compare the reported key, ledger and metadata with the [bundle identity](INSTALL-INIT-REFERENCE.md#bundle-identity-and-storage). Investigate the interrupted write or changed files before retrying. The materializer refuses to overwrite a conflicting bundle |
| Collection reports damaged or unrecorded entries | Inspect the reported paths and the publication record. Preserve unresolved entries and follow the [retention rules](INSTALL-INIT-REFERENCE.md#bundle-retention) for verified bundles |

## Next steps

- [Update to a named release](INSTALL-UPDATE.md) moves your install to a release you name.
- [Release protocol reference](INSTALL-RELEASE-REFERENCE.md) defines the releases and payload that check and update
  accept.
