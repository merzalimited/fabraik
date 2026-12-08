---
description: "Check an installed repository to see what needs attention: blank starter pages, changed shared files, newer releases and the size of `AGENTS.md`. Check writes nothing."
---

# Check an install

Check an installed repository to see what needs attention: blank starter pages, changed shared files, newer releases
and the size of `AGENTS.md`. Check writes nothing.

```text title="Usage"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" check [--target "{{TARGET}}"] [--from "{{TAG}}"]
```

Replace `{{FABRAIK_DISTRIBUTION}}` with the path of your Fabraik distribution and `{{TARGET}}` with the installed
repository's root. `{{TAG}}` is the originally installed release, needed only where no record exists, as
[The installed release baseline](#the-installed-release-baseline) explains. For example:

```sh title="Terminal"
node "{{FABRAIK_DISTRIBUTION}}/scripts/fabraik.mjs" check --target "{{TARGET}}"
```

Check reports four categories, each as healthy, a finding or unavailable, and exits with one of the codes in
[Read the report](#read-the-report).

## Run the check

Check is noninteractive. The target must be a git-worktree root; `--target` defaults to the current directory. Run the
command from a Fabraik distribution containing its runtime modules; a source checkout is unnecessary.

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

Once check validates the target root, the report covers all four categories independently. A healthy category says
that no action is needed. A finding names the evidence and remedy. An unavailable category names the missing
observation. The report goes to standard output, and only a usage error goes to standard error.

| Category | What check observes | Next action |
|---|---|---|
| `blanks` | The starter marker in `AGENTS.md`, the profile, glossary, tracker and three standards documents; with the documentation sweep on, also each of the three format pages that exists; check also names missing or unreadable documents | Complete the repository-specific pages and remove `<!-- fabraik-starter:blank -->`; restore missing documents or accessible regular files |
| `drift` | Shared files, modes, manifest entries and rendered-seat witnesses compared with the trusted installed release and validated working settings. A file the index records with a mode other than `100644` or `100755` is a finding that reads `index mode <mode>`, such as `index mode 120000` | Review and restore the expected release bytes or manifest. For seat overrides, apply `node scripts/factory-sync.mjs --render` and check again. Without a trusted baseline, check labels local manifest-relative observations as such and reports release-relative drift as unavailable |
| `lag` | Eligible immutable published releases after the installed release, ordered by publication time then release identifier, including prereleases; check names the installed tag and the newest tag, printed after `latest` | Review the newer releases' decisions and choose an update tag. This is a publication count, not version arithmetic. Failed, malformed or incomplete reads, or an absent installed release, mean unavailable rather than zero; repair read access or the baseline and retry |
| `manual` | Root `AGENTS.md` bytes and shared-region bytes; actionable findings begin at 29492 root bytes (`near`) and intensify at 32768 or above (`at or above`). Both yield exit 1 when all categories are available | Shorten the root manual and link supporting documents. Check compares against Codex's default **combined** allowance of 32768 bytes; it proves neither the configured allowance nor the size of all loaded project instructions |

| Check exit | Meaning |
|---|---|
| 0 | Check observes all four categories as healthy; lag may be a valid zero |
| 1 | Actionable findings, with every category available |
| 2 | Invalid command arguments |
| 4 | At least one category is unavailable, even if other categories also have findings |

## Next steps

- [Update to a named release](INSTALL-UPDATE.md) moves your install to a release you name.
- [Release protocol reference](INSTALL-RELEASE-REFERENCE.md) defines the releases and payload that check and update
  accept.
