---
description: The template you copy to write a release's fixed notes record.
---

# Release notes template

Copy this template to `docs/releases/{{TAG}}.md` and fill every field from observed facts. In the Publication field,
replace `{{CANONICAL_REPOSITORY}}` with the repository that publishes the tag. Replace `{{REQUIRED_SETTINGS}}` with
`none` when an update must ask for no setting. Otherwise, name the required settings from `runtimes`, `greptile`,
`docSweep` and `planApproval`, joined by a comma and a space.

Use a real preparation date in `YYYY-MM-DD` form. Record unavailable evidence and its next action explicitly. The release build reads the notes line by line, not as rendered Markdown: it takes a heading line or a line starting `Required settings:` wherever it sits, and refuses a line whose first non-space characters are three or more backticks or tildes, or that holds `<!--`. Write commands as inline code inside a sentence, and keep examples of headings or the `Required settings` line out of the notes.
The file in the tagged checkout is the fixed notes record. See
[version and release meaning](INSTALL.md#versions-and-release-records) for the facts GitHub supplies after publication.

---

```markdown title="docs/releases/{{TAG}}.md"
# Fabraik {{TAG}}

Tag: `{{TAG}}`

Prepared: `{{PREPARED_DATE}}`

Release intent: `{{PRERELEASE_OR_STABLE}}`

Required settings: `{{REQUIRED_SETTINGS}}`

Publication: once published, [this tag's GitHub release page](https://github.com/{{CANONICAL_REPOSITORY}}/releases/tag/{{TAG}})
supplies the actual publication timestamp, immutable status and asset details. These notes record preparation.

## Changes

Describe the user-visible result and the distribution's scope. Link the install guide at `../INSTALL.md`.
For a public release, point readers to `LICENSE`, `COPYRIGHT` and `THIRD-PARTY-NOTICES.md` in this tag's checkout.

## Compatibility and limits

Name prerequisites, supported hosts and platforms, baseline or migration requirements, access limits and known
runtime limitations. State any customer agreement or adoption work that remains separate. Explain breaking changes
in reader terms; do not infer licence rights from the version number.

## Evidence

Link exact tested revisions and observed receipts. Distinguish automated fixture checks, semantic review, human
installs, real adoption and publication read-back. Name each missing observation and what would settle it.

## You must decide

- Runtimes: Claude Code, Codex or both, and, for both, whether to authorize cross-family sharing.
- Board: existing GitHub Project owner, kind and number, or confirmed personal-board creation.
- Optional review: whether to connect and enable Greptile; identify any other changed review decision.
- Settings: name each settings key this release adds, with its default when the settings file leaves it out and what it does. Each bullet under `You must decide` becomes one entry of the release asset's `decisions` verbatim, which `update` prints before it writes anything; write it as one line, or continuation lines indented two spaces, in plain text with no Markdown link syntax; a bare URL is plain text.
- Permissions: personally select the required runtime mode and trust the project and current hooks as the
  install guide's section 4, select runtime permissions and trust the project, describes.
- Update: remain on the current release or choose this explicit tag after reviewing its compatibility and decisions;
  retain the original baseline where `--from` is needed.
- Migration: name only the steps this release adds to or changes in an update from the previous release, in order, each with the check that confirms it, or write none; for every other step give the bare URL of docs/INSTALL-UPDATE.md or of the earlier release's notes at this release's tag instead of restating their recipe.

## You can adopt

Write one bullet for each pack, optional setting or standards rule this release adds or strengthens since the
previous release. Start it with its kind, `Pack`, `Setting` or `Standards rule`, then a colon and its name. Then
say when it applies in plain repository terms, in a sentence starting `Applies where`, and why it helps, in a
sentence starting `Helps by`. End with two links. After `Held in`, link the file and heading that hold it at this
tag's address, `https://github.com/{{CANONICAL_REPOSITORY}}/blob/{{TAG}}/` followed by its path and heading anchor, so
the link shows the text this release shipped. After `Apply it through`, link the existing route that applies it,
relative to this file where the documentation site publishes that page, as the Changes section links the install
guide, and at this tag's address otherwise. Continue a long bullet on lines indented two spaces. Link rule text rather
than copying it, so each rule keeps one home; quote text only where no file in this tag holds it. Where the release
adds nothing, write `none` as the section's only line.
```

## Where to go next

- [Immutable release records](INSTALL-RELEASE-REFERENCE.md#immutable-release-records) says which copy of the notes is the fixed record and when a correction needs a new release.
- [The release](INSTALL-RELEASE-REFERENCE.md#the-release) says what GitHub must report before a release counts as published.
- [Publish a release](INSTALL-RELEASE-REFERENCE.md#publish-a-release) gives the commands from merged notes to a verified live release.
- [Release addresses](HTML-RENDERING.md#release-addresses) says where to find public release documents and when a release address goes live.
