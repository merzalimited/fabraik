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
| `blanks` | The starter marker in `AGENTS.md`, the profile, glossary, tracker and three standards documents; with the documentation sweep on, also each of the three format pages that exists; check also names missing or unreadable documents | Complete the repository-specific pages and remove `<!-- fabraik-starter:blank -->`; restore missing documents or accessible regular files |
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

A repository that holds a lock, `fabraik-lock.json` in its `.agents` folder, is a Home, set up by
[`init --home`](INSTALL-INIT-REFERENCE.md#set-up-a-home). It holds no vendor tree, so check judges only its lock and
its cache, each against the release the lock names, which check proves as it does for an installed workflow. It makes no
GitHub writes. `--from` is a usage error here, exit 2: the lock names the release. Check also reads the lock committed
at `HEAD` through Git, leaving out the repository variables it inherits, and requires the lock in the work tree to name
the same release field by field, so it judges the lock a clone of the Home receives. Line endings a checkout converts
are no difference. It reads only the objects the clone holds, fetching nothing, and reads the lock's path literally
whatever pathspec preference Git's environment sets. Check needs Git 2.45 or later, the first Git that can refuse a fetch,
and an older Git is reported unavailable with `Git 2.45 or later is needed to read a Home without fetching`, whatever
the Home's configuration. A current branch whose ref names no commit is reported with `HEAD does not resolve to a commit`.

A target that holds both a lock and `.agents/factory-manifest.json` exits 1 with
`check refused: target holds both a Home lock and an installed manifest; keep only one of them`.

| Line | Exit |
|---|---|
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

## Next steps

- [Update to a named release](INSTALL-UPDATE.md) moves your install to a release you name.
- [Release protocol reference](INSTALL-RELEASE-REFERENCE.md) defines the releases and payload that check and update
  accept.
