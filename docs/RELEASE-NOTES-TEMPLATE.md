---
description: The template you copy to write a release's fixed notes record.
---

# Release notes template

Copy this template to `docs/releases/{{TAG}}.md` and fill every field from observed facts. In the Publication field,
replace `{{CANONICAL_REPOSITORY}}` with the repository that publishes the tag. In the front matter,
`requiredSettings` is a JSON list: `[]` means an update asks for no setting; otherwise name the required settings
from `runtimes`, `greptile` and `planApproval`, each once.

The release build reads only the `fabraikRelease` front matter; the body below it is ordinary Markdown, so it may use numbered lists, fenced code blocks, links and HTML comments. Write the front matter exactly as `JSON.stringify(value, null, 2)` prints it: two-space indentation, each list entry on its own line and no key twice; the build refuses any other spelling. It holds only `fabraikRelease`, which holds exactly `decisions`, `requiredSettings` and `adoptable`. Keep the body a short changelog of about 30 to 50 lines.

Write the body to Tier 2 of [the documentation standard](../src/docs/DOCUMENTATION-STANDARD.md#tier-2-reference-and-troubleshooting). Lead with what changed for the reader.

Each `decisions` entry is one line of plain text with no Markdown link syntax; a bare URL is plain text. `update` prints the decisions before it writes anything. List at least one. Cover these where they apply:

- Runtimes: Claude Code, Codex or both, and, for both, whether to authorize cross-family sharing.
- Board: existing GitHub Project owner, kind and number, or confirmed personal-board creation.
- Optional review: whether to connect and enable Greptile; identify any other changed review decision.
- Settings: each settings key this release adds, with its default when the settings file leaves it out and what it does.
- Permissions: personally select the required runtime mode and trust the project and current hooks, as the install guide's section 4, select runtime permissions and trust the project, describes.
- Update: remain on the current release or choose this explicit tag after reviewing its compatibility and decisions; retain the original baseline where `--from` is needed.
- Migration: only the steps this release adds to or changes in an update from the previous release, in order, each with the check that confirms it, or `none`; for every other step give the bare URL of docs/INSTALL-UPDATE.md or of the earlier release's notes at this release's tag instead of restating their recipe.

Each `adoptable` entry is one line naming one thing an adopter may want to change since the previous release. Start it with its kind from this table, then a colon and its name.

| Kind | Use it for |
|---|---|
| `Pack` | A pack this release adds or strengthens |
| `Setting` | An optional setting this release adds or strengthens |
| `Standards rule` | A standards rule this release adds or strengthens |
| `Superseded policy` | A rule an adopter's own documents may still hold that this release's guidance replaces |
| `Retired check` | A test, check or run an adopter may still require that this release no longer asks for |
| `Starter file` | A starter document this release improves, which an existing install does not receive |

Give a superseded policy or retired check its own entry even where a `Standards rule` entry replaces it, and have its `Applies where` sentence describe the old rule as an adopter's document would state it. A step an adopter must take to update belongs under Migration, not here.

Then say when it applies in plain repository terms, in a sentence starting `Applies where`, and why it helps, in a sentence starting `Helps by`. End with `Held in` and `Apply it through`, each with a link. After `Held in`, link the file and heading that hold it at this tag's address, `https://github.com/{{CANONICAL_REPOSITORY}}/blob/{{TAG}}/` followed by its path and heading anchor, so the link shows the text this release shipped. After `Apply it through`, link the existing route that applies it, at this tag's address. Link rule text rather than copying it, so each rule keeps one home; quote text only where no file in this tag holds it. Where the release has nothing of any kind, write `[]`.

Use a real preparation date in `YYYY-MM-DD` form. Record unavailable evidence and its next action explicitly.
The file in the tagged checkout is the fixed notes record. See
[version and release meaning](INSTALL.md#versions-and-release-records) for the facts GitHub supplies after publication.

---

```markdown title="docs/releases/{{TAG}}.md"
---
{
  "fabraikRelease": {
    "requiredSettings": [],
    "decisions": [
      "Runtimes: {{RUNTIME_DECISION}}",
      "Update: {{UPDATE_DECISION}}"
    ],
    "adoptable": [
      "Pack: {{NAME}}. Applies where {{WHEN}}. Helps by {{WHY}}. Held in {{HELD_IN_LINK}}. Apply it through {{APPLY_LINK}}."
    ]
  }
}
---

# Fabraik {{TAG}}

Tag: `{{TAG}}`

Prepared: `{{PREPARED_DATE}}`

Release intent: `{{PRERELEASE_OR_STABLE}}`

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
```

## Where to go next

- [Immutable release records](INSTALL-RELEASE-REFERENCE.md#immutable-release-records) says which copy of the notes is the fixed record and when a correction needs a new release.
- [The release](INSTALL-RELEASE-REFERENCE.md#the-release) says what GitHub must report before a release counts as published.
- [Publish a release](INSTALL-RELEASE-REFERENCE.md#publish-a-release) gives the commands from merged notes to a verified live release.
- [Release addresses](HTML-RENDERING.md#release-addresses) says where to find public release documents and when a release address goes live.
