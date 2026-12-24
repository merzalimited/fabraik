---
description: The release format that `check` and `update` accept, as the release loader reads it, and what a release number and its records mean. Use it to judge which release `check` and `update` accept.
---

# Release protocol reference

The release format that `check` and `update` accept, as [the release loader](../scripts/lib/fabraik-release.mjs) reads
it, and what a release number and its records mean. Use it to judge which release `check` and `update` accept.

```json title="fabraik-release.json"
{
  "format": 2,
  "tag": "{{TAG}}",
  "renderer": 1,
  "decisions": ["{{DECISION}}"],
  "requiredSettings": ["{{SETTING}}"],
  "adoptable": ["{{ADOPTABLE}}"],
  "manifest": { "canonical": "merzalimited/fabraik", "entries": [{ "path": "{{PATH}}", "sha256": "{{SHA256}}" }] },
  "files": [{ "path": "{{PATH}}", "base64": "{{BASE64}}" }]
}
```

This is the shape of a release's one asset, `fabraik-release.json`. Each placeholder stands for a value that
[Asset fields](#asset-fields) and [Manifest entries](#manifest-entries) describe. The loader accepts the asset only when
the tag is the one requested and each file decodes to its manifest entry's fingerprint.

| Entry | What it gives |
|---|---|
| [The release](#the-release) | What GitHub must report about the release and its asset, and how the asset is downloaded |
| [Asset fields](#asset-fields) | Each field of `fabraik-release.json` and its accepted value |
| [Manifest entries](#manifest-entries) | Entry shapes, fingerprints, file modes and the `AGENTS.md` payload |
| [Paths](#paths) | The paths a release may name and the checks that finish before any write |
| [The installed release record](#the-installed-release-record) | The `release` record of the installed manifest |
| [Versions and release records](#versions-and-release-records) | What a release number signals, and which release record is fixed |
| [Publish a release](#publish-a-release) | The command, the comparison and the owner's yes at each step from merged notes to a verified live release |

## The release

GitHub must report a non-draft, immutable, published release with a numbered tag. Tags match
`^v?\d+\.\d+\.\d+(?:-[A-Za-z0-9][A-Za-z0-9.-]*)?$`; the loader accepts prereleases.

The release must contain exactly one uploaded asset named `fabraik-release.json`. Its positive asset identifier and
`sha256:<64 lowercase hexadecimal digits>` digest come from canonical GitHub metadata. The downloaded bytes must match
that digest and the declared size. The asset is between 1 byte and 64 mebibytes; the loader also bounds the total
decoded file bytes at 64 mebibytes.

Release proofs are bound to the requested canonical repository, either public `merzalimited/fabraik` or private
`zaingulel/fabraik`. Public downloads use anonymous HTTPS requests; private reads use authenticated `gh`. Every load
also needs `gh` installed and signed in, because it verifies two attestations:

- `gh release verify <tag> --repo github.com/<canonical repository> --format json` must attest the release and name its
  commit. Init requires that commit to equal the one the tag names.
- `gh release verify-asset <tag> <file> --repo github.com/<canonical repository>` must attest the downloaded bytes of
  `fabraik-release.json`. The loader writes them to a private temporary file and removes it afterwards.

A failure prints one of these lines. The cause says to install `gh` or run `gh auth login` where that is the reason.

```text title="Output"
release <tag> attestation could not be verified (<cause>)
release asset fabraik-release.json of <tag> attestation could not be verified (<cause>)
```

Metadata and asset self-addresses must match that repository and their
identifiers. Downloads use the fixed asset-identifier endpoint
and application programming interface (API) version `2026-03-10`. The loader accepts only its allowed asset redirect
domains and never follows a payload-supplied download address. Catalog reads must complete before check reports lag.

## Asset fields

The asset uses Unicode Transformation Format (UTF-8) encoding and is a JavaScript Object Notation (JSON) object with
exactly these fields, each required except `adoptable`, which format 2 requires and format 1 does not carry:

| Field | Type | Accepted value |
|---|---|---|
| `format` | Number | `1` or `2`; this distribution reads both |
| `tag` | String | The exact requested release tag |
| `renderer` | Number | `1`, the running distribution's seat-rendering contract |
| `decisions` | Array of strings | An array of nonblank strings, shown before setup questions |
| `requiredSettings` | Array of strings | An array of distinct names from `runtimes`, `greptile`, `planApproval`; the notes' front matter supplies it |
| `adoptable` | Array of strings | Format 2 only: this release's own adoptable entries, which the notes' front matter supplies, empty where the release adds none; the reader checks only that each is a nonblank string |
| `manifest` | Object | Exactly `{ "canonical": ..., "entries": [...] }`, with the requested supported repository identity |
| `files` | Array of objects | Exactly one `{ "path": ..., "base64": ... }` per manifest entry; base64 must be canonical and decode to bytes with the entry's fingerprint |

## Manifest entries

`path` and `base64` are strings. Each `sha256` is a 64-character lowercase hexadecimal Secure Hash Algorithm 256-bit
(SHA-256) fingerprint of the decoded file or shared-region bytes. Each entry is exactly one of these:

- `{ path, sha256 }`
- `{ path, sha256, executable: true }`
- `{ path: "AGENTS.md", region: "factory-shared", sha256 }`, for `AGENTS.md` only

A file is regular, with Git mode `100644` by default or `100755` for `executable: true`. The loader accepts neither
symlink entries nor arbitrary regions. The AGENTS payload contains only the UTF-8 shared-region bytes, ending at a line
boundary. It excludes both markers and the customer prefix and tail.

## Paths

Paths are relative forward-slash paths. The loader rejects empty, dot, dot-dot and `.git` segments, backslashes,
control characters, reserved platform names and unsupported filename characters. It also rejects duplicate,
case-folded or Unicode-folded, and ancestor/descendant file collisions.

The loader excludes the customer-owned paths, the four carried lint scripts, the settings and the installed manifest.
The exclusion covers folded-name and ancestor/descendant collisions with them.

File-set, kind, mode, hash, format and ownership checks finish before release-derived target-entry access or writes.
Unsupported formats, renderers or required setting names require a newer Fabraik distribution.

## The installed release record

The installed manifest's optional `release` record contains exactly `tag`, positive integer `id`, positive integer
`assetId`, and the canonical asset `digest`. Identifiers must be safe integers, no greater than 9007199254740991. It
stores provenance for [the baseline procedure](INSTALL-CHECK.md#the-installed-release-baseline), not the release's
decisions or customer answers.

Init writes the record on a fresh install from a copy at a release tag, after it proves the copy's manifest entries
equal that release's. A copy at no release tag gets no record. Update rewrites the record to the release it installs.

## Versions and release records

A release number identifies one distribution. In `major.minor.patch`, the major number signals a change that may need
a project to adapt. The minor number adds capabilities, and the patch number corrects defects within that line.

Before 1.0, minor releases may also change compatibility. `0.1.0` is an early prerelease, so read each release's
compatibility notes and decisions rather than assuming an update is safe from its number. A version number grants no
licence entitlement or fallback right; those belong to the separate customer agreement.

Updates are explicit. Check can report newer eligible releases, including prereleases, but does not install them.
Choose a tag, review its notes and decisions, and use the [update procedure](INSTALL-UPDATE.md). The installed
baseline identifies the starting release; it is not an instruction to follow the newest release.

### Immutable release records

With [GitHub immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases),
GitHub locks published assets and their tag. It still permits editing the release title, notes, and prerelease or
`latest` flags. The fixed record is `docs/releases/{{TAG}}.md` in the tagged checkout. Its preparation date records when
the text was prepared. Use the matching GitHub release for the publication timestamp, immutable status and asset facts.
When a correction changes locked content, it requires a new release.

Use the [private hosted-address check](#publish-and-verify) to complete private publication. For a public release,
use the [tagged documentation check](#public-publication).

### Release-notes template

The [release-notes template](RELEASE-NOTES-TEMPLATE.md) records changes, compatibility, evidence, decisions and what an
adopter can adopt. The [v0.1.0 notes](releases/v0.1.0.md) distinguish prepared content from publication and outstanding
adoption evidence.

A change to the notes alone takes one primary cross-family review pass at the `code` tier, as [the repository
profile](../.agents/REPOSITORY.md#architecture-seams) records. Its dispatch asks the reviewer to check each decision in the notes' front matter against its sources. It asks the reviewer to check the `adoptable` entries against what the tag ships, comparing the reviewed head with the previous release's tag: each optional thing the release adds, strengthens, supersedes, retires or improves that fits a kind in the template's table has one entry, and an empty list stands only where nothing does. Each entry starts with its kind and name, says when it applies in a sentence starting `Applies where` and why it helps in a sentence starting `Helps by`, and ends with two links. Its `Held in` link uses the tag's address and reaches the named file and heading, checked against the reviewed head because the tag does not exist yet; its `Apply it through` link reaches an existing route that applies it. What each entry says stays with this review.

The build reads only the front matter: the lines between a first line `---` and the next line `---`, which must be canonical JSON. The body below it is ordinary Markdown and is not read. The first of these rules the notes break gives the refusal's cause, in this order:

1. The notes are in the older prose format: line 1 is not `---`, their first nonblank line, trimmed, does not begin with `---` unless it begins with `----`, a Markdown rule the docs site does not read as front matter, and a line is exactly `## You must decide`.
2. The notes open with no front matter: line 1 is not `---` in any other case.
3. The front matter has no closing `---` line.
4. The front matter is not JSON, and the cause carries the parser's message.
5. The front matter is not canonical JSON: its text differs from `JSON.stringify(value, null, 2)` of what it parses to, which also refuses a repeated key.
6. The front matter holds no `fabraikRelease` object.
7. The front matter holds a key besides `fabraikRelease`.
8. `fabraikRelease` does not hold exactly `decisions`, `requiredSettings` and `adoptable`.
9. `decisions` is not a list of at least one nonblank string.
10. `requiredSettings` does not list distinct names from `runtimes`, `greptile`, `planApproval`.
11. `adoptable` is not a list of nonblank strings, empty where the release adds none.

Notes in the older prose format keep their metadata in their published assets; a trial build of an edited note reads such a note only to recognise that format, and builds no asset from it.

The review asks for the compatibility, migration and permissions claims and for any sentence that
contradicts the rule it summarizes. The `Migration` bullet states only what this release adds to or changes in an
update from the previous release and gives the bare URL of [the update guide](INSTALL-UPDATE.md) or the earlier
release's notes for the rest, so the reviewer checks the delta, never a restated recipe. Findings settle under the **Finding bar**,
**Repair** and **Repair stop** bullets of
[the review reference](../src/.agents/skills/resume/references/review-and-push.md#6-verify-and-review).

A release's notes always merge through a pull request, whatever the direct-route gate admits, and that pull request
merges like any other. The release commit is the commit on `main` that contains the notes and passes the manual
[release candidate workflow](../.github/workflows/release-candidate-windows.yml). That workflow runs on GitHub's
hosted Windows runner and changes no repository variable. Every other pull request keeps its own Windows route, and
no other work waits. Who approves a run on a release commit depends on whether its runner minutes are billed:

- On public `merzalimited/fabraik`, GitHub-hosted runners are free. The release job dispatches step 5's run, and the
  run on any later release commit step 6 makes, with no separate owner approval.
- On private `zaingulel/fabraik`, hosted runner minutes are billed. The owner's standing approval of one hosted run
  per release covers step 5, and any further run is the owner's decision.

Neither route approves publication: the release itself still needs the owner's yes, as step 3 of
[Prepare and draft](#prepare-and-draft) says.

1. Pin the drafting baseline: the `main` commit the notes first describe. Draft the notes against it and open them
   as a draft pull request.
2. In the notes' Evidence, mark hosted certification as pending. Say it is the run titled `Hosted Windows check of
   <release commit>`, where the release commit is the commit the release's tag names.
3. Before the final review, reconcile in one batch the commits merged to `main` since the baseline. Add each to the
   notes, and review any changed compatibility, migration, permissions claim and any decision or adoptable entry in the notes' front matter. Then collect
   every wording repair the review asks for and push them together, so the notes converge on one final head.
4. Mark the pull request ready and merge it. If `main` moves before the merge, add its new commits to the notes the
   same way when you update the branch. The merge commit is the release commit.
5. Certify the release commit. Run `git fetch origin main`, which must exit 0. Then check that `git diff --quiet
   origin/main <release commit> -- ':(top).github/workflows/release-candidate-windows.yml'` exits 0. The run uses
   `main`'s copy of the workflow, so if that copy differs, stop and bring the difference to the owner. Otherwise run
   `gh workflow run release-candidate-windows.yml --repo zaingulel/fabraik --ref main -f candidate=<release commit>`
   with the full 40-character commit. For public publication, use `merzalimited/fabraik` as the repository. Other merges
   to `main` do not matter, because the tag names the tested commit.
6. If the run fails, draft and tag nothing. Fix the defect through an ordinary pull request into `main` that also
   updates the notes to cover everything its merge commit ships. That merge commit becomes the release commit, and
   its run is a further run.

A run on a candidate before the notes merge needs the owner's approval each time, on either repository. Ask for one
when the release touches code that behaves differently on Windows.

Tests that passed on the laptop runner have failed on the hosted runner, whose Windows account reaches its temporary
folder through a short name.

Before a big release, file a card from the [newcomer journey card template](NEWCOMER-JOURNEY-TEMPLATE.md).
That card checks that the docs site alone takes a newcomer from install through a first card to an update.

## Publish a release

Publishing starts once the notes' pull request has merged, as [Release-notes template](#release-notes-template) says.
Each step names its command and what its output must equal. The commands show the private publication route.
For public publication, use `merzalimited/fabraik` in every repository argument and API path, and follow
[Public publication](#public-publication). A difference at any step stops publication. Fix its cause through a pull
request; never edit the asset or the release by hand to make a comparison pass.

### Prepare and draft

1. Pin the release commit. Take the pull request into `main` that merged last of the notes and any fix that followed
   them. `gh pr view <that pull request> --repo zaingulel/fabraik --json state,baseRefName,mergeCommit,headRefOid`
   must show `MERGED` and base `main`. The release commit is `mergeCommit.oid`. Run `git fetch origin main
   refs/pull/<that pull request>/head` first. `git merge-base --is-ancestor <release commit> origin/main` must exit
   0. Then `git --no-replace-objects rev-parse <mergeCommit>^{tree}` gives the merge tree. It must equal `git
   --no-replace-objects rev-parse <headRefOid>^{tree}`, the head the notes' review settled. List successful manual
   runs with `gh run list --repo zaingulel/fabraik --workflow release-candidate-windows.yml --event workflow_dispatch
   --branch main --status success --json databaseId,displayTitle,url`. One must be titled `Hosted Windows check of
   <release commit>`.
   For that run, `gh run view <databaseId> --repo zaingulel/fabraik --json jobs,headSha` must show the job `hosted
   Windows check` with conclusion `success`. The workflow that ran comes from `headSha`, so `git diff --quiet
   <headSha> <release commit> -- ':(top).github/workflows/release-candidate-windows.yml'` must exit 0. Its log, from
   `gh run view <databaseId> --repo zaingulel/fabraik --log`, must hold `"source":"<release commit>"` from the
   installed suite. Keep the run's address for step 4.
   The release commit must hold the composer, `scripts/gates/candidate.mjs`, and its `tree:` commands in
   `package.json`, which the workflow runs to compose the installed layout from `src/`.
2. Build and validate the asset. Run `node scripts/release-asset.mjs <tag> --revision <release commit> --out <file>`,
   with `<file>` named `fabraik-release.json` in a new temporary folder outside the checkout. Accept exit 0 only. The
   command reads only the release commit's Git objects, never a checkout. It packages each shared file from its
   authored source under `src/`, and each `.claude/skills/` copy from its source under `src/.agents/skills/`. While the
   installed copy of a shared file is committed at the repository root, it certifies the source against that copy as
   the golden master: both must be regular files, the source with the mode the manifest gives and the copy with the
   source's mode, and their bytes must match, except that for `AGENTS.md` only the shared region must match. A copy whose
   bytes, shared region or mode differ from its source refuses the build with a line naming both paths. A source whose
   mode differs from the manifest's, a source that is absent and a source or copy that is not a regular file refuse it
   with a line naming that one path. An absent copy is not refused: the asset takes the file from its source. A current release commit
   holds installed copies only of the ten files `scripts/gates/pointers.test.mjs` names. A contributor job's review
   and delivery run under the Home's last approved release, as Architecture seams in [AGENTS.md](../AGENTS.md) says,
   while the candidate itself is certified by the release candidate workflow on reviewed `main`, which step 5 of the
   numbered notes procedure above runs against the release commit that step 1 here pins. Its printed line
   gives the file, the commit, the size, the digest, the decision count, the adoptable count and the required
   settings. The decision count must equal the entries of `decisions` in the notes' front matter, the adoptable
   count the entries of `adoptable`, and the settings must equal its `requiredSettings`. Fix a refusal through a pull request.
3. Get the owner's yes naming the exact release commit, tag and asset digest. Publishing is the owner's action.
4. Create the draft. `gh release create <tag> <file> --repo zaingulel/fabraik --draft --target <release commit> --title
   "Fabraik <tag>" --notes-file <body>`. Add `--prerelease` where the notes' `Release intent` says so. The body
   summarizes the notes, links them at the release commit and links the passing hosted run.
5. Read the draft back before publishing. `gh release view <tag> --repo zaingulel/fabraik --json
   isDraft,targetCommitish,assets` must show a draft targeting `<release commit>`. It must hold exactly one asset,
   `fabraik-release.json`, whose digest equals the printed one. `gh api
   repos/zaingulel/fabraik/git/matching-refs/tags/<tag>` must show no `refs/tags/<tag>`, or one whose object is
   `<release commit>`. On any difference, stop publication and delete nothing. Tell the owner, who removes the draft in
   GitHub's release page after confirming it is still a draft, before starting again from step 2. A published immutable
   release can be neither replaced nor its tag reused.

### Publish and verify

1. Publish. `gh release edit <tag> --repo zaingulel/fabraik --draft=false`. The draft comes first because an immutable
   release locks its assets and tag at publication.
2. Read back after publishing with
   `gh release view <tag> --repo zaingulel/fabraik --json tagName,url,publishedAt,isImmutable,isDraft,assets`.
   Require the selected tag, its release page and publication timestamp, an immutable non-draft release and the same
   asset digest.
   `gh release verify <tag> --repo zaingulel/fabraik` must resolve the tag to `<release commit>`.
   `gh release verify-asset <tag> <file> --repo zaingulel/fabraik` must succeed. These are the two checks every
   load of the release makes, as [The release](#the-release) says. A mismatch in locked content needs a
   new release, as [Immutable release records](#immutable-release-records) says.
3. Once a `main` deployment run has built it, open the live versioned documentation address as
   [Release addresses](HTML-RENDERING.md#release-addresses) says and require its identity line to name the release.
   For public publication, also follow the [public documentation check](#public-publication).

### Public publication

Prepare the public genesis with its matching manifest identity and origin. Merge the public release-notes pull request,
verify its reviewed tree and certify its exact merge commit on the hosted Windows candidate workflow. Review
`THIRD-PARTY-NOTICES.md` at that commit and confirm notice coverage for the release asset, installation, updates and
standalone extraction. Rebuild the asset from that commit and obtain the owner's approval for that commit, tag and digest.

Before creating the draft, read the immutable-release setting with repository Administration read access:

```sh title="Terminal"
gh api --method GET repos/merzalimited/fabraik/immutable-releases -H 'X-GitHub-Api-Version: 2026-03-10' --jq .enabled
```

Require `true`. Stop if the setting is disabled or unavailable. A setting change needs separate owner authorization.
Follow [Prepare and draft](#prepare-and-draft) and steps 1 to 3 of [Publish and verify](#publish-and-verify).
Replace `zaingulel/fabraik` with `merzalimited/fabraik` in every repository argument and API path in those steps.
After publication, repeat the setting read and require `true`.
[GitHub's setting endpoint](https://docs.github.com/en/rest/repos/repos?apiVersion=2026-03-10#check-if-immutable-releases-are-enabled-for-a-repository)
describes the setting read.

Clone the public tag using [Obtain the fixed distribution](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution).
In that checkout, `git rev-parse HEAD` must print the approved release commit. Open `README.md`, the install guide
and the fixed notes at `docs/releases/{{TAG}}.md`. Confirm that the notes name the selected tag and the checkout
contains `LICENSE`, `COPYRIGHT` and `THIRD-PARTY-NOTICES.md`. Record the checkout revision, release page,
publication timestamp, immutable status and verified asset digest.

Replay fresh installation and adopter migration through the live public endpoint. Live adopter changes follow their
own approval routes. Public publication is complete once the tagged documentation, GitHub release and asset
verification, and the replay results agree with the approved release.

## Next steps

- [Update to a named release](INSTALL-UPDATE.md) moves an installed copy to a chosen release.
- [Check an install](INSTALL-CHECK.md) reports newer releases and drift from the installed one.
