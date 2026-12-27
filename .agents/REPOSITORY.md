# Fabraik repository profile

What is true of this repository alone. `AGENTS.md` holds the rules every session needs and points here; skills
and seats read the Conventions table below by row name.

## Product

`src/` is the authored source; the installed layout is composed from it and never committed, except the ten root
files `scripts/gates/pointers.test.mjs` names. The public canonical repository is `merzalimited/fabraik`. `scripts/fabraik.mjs` installs the workflow,
checks an installed copy and updates it to a named release. [docs/INSTALL.md](../docs/INSTALL.md) owns these commands
and their ownership boundary.

### Adopters and release updates

Keep the adopter inventory and each repository's last verified release in private records. Ask the release operator
for the inventory before preparing update cards.

For each published Fabraik release, first search installed `.agents/factory-manifest.json` files in every repository
the owner's GitHub access can search, excluding both canonical repositories, and keep manifests whose `canonical` is
`zaingulel/fabraik` or `merzalimited/fabraik`. Read each adopter's default-branch manifest, refresh the release in the private inventory for
every listed repository, and add missing adopters before filing cards. Treat unavailable or truncated search results
as incomplete.

Before moving the release update cards to `Ready`, run the release as a canary on the owner's live Home with Herdr on: a
separately approved update job, as [Update the workflow](../docs/INSTALL-UPDATE.md) says, with its drain and activation
steps. After activation, take one coordinated project with a job through
[its root update](../src/.agents/skills/resume/references/herdr-home.md). Move the cards to `Ready` only once that root update has
completed; a hold is not a pass, and is cleared as that page says before the canary is run again.

File a release update card in every listed repository using the existing [to-tickets](../src/.agents/skills/to-tickets/SKILL.md)
checks, reusing a matching card. Each adopter's own workflow governs applying it; the named-release procedure is in
[docs/INSTALL.md](../docs/INSTALL.md#update-to-a-named-release).

The installed upgrade tests use synthetic predecessors. [Operator replay](../docs/INSTALL-EVIDENCE.md#release-upgrades-from-real-tags) covers real release proofs and adopter baselines.

## Architecture seams

Fabraik's own facts live outside the manifest and outside `src/`: `scripts/lib/board-config.mjs` (board), the
constants in `scripts/lib/doc-lint.mjs` (document lint policy), `package.json` (commands),
`.github/workflows/tests.yml` (required check), the tail of `AGENTS.md`, this file, and the documents `docs/README.md`
indexes.

Fabraik's own site is the shared docs-site utility plus files only this repository holds:
`docs-site/docusaurus.config.js`, `docs-site/fabraik-reference-pages.mjs`, `docs-site/fabraik-reference/`,
`docs-site/src/components/FabraikReferenceTable.js`, `docs-site/src/css/fabraik-reference.css` and the guides in
`workflow/`. For an adopter, the shared files under `src/docs-site/` build and publish only that repository's own
product documentation, refuse any file the manifest lists, and carry no mode that publishes Fabraik's guides,
reference pages, skills, charters or workflow rules; Fabraik-specific site behaviour belongs in the local files above.
The test `ANTI-REGRESSION: the adopter manifest excludes Fabraik guides and references` in
`scripts/lib/repo-invariants.test.mjs` keeps those local files out of the manifest.

The optional gates under `scripts/gates/` are a seam a consumer may fill. This repository fills
`scripts/gates/pre-commit` with `scripts/lib/factory-commit.mjs`, and `scripts/gates/pre-push-main` with
the starter gate run on the engine at its source, `node src/scripts/lane.mjs gate`, both outside the manifest; `.agents/lane-policy.json`
holds this repository's lane policy. Every change reaches `main` through a pull request, a settings save and a seat
retune included, documentation at the `document` tier where `job-evidence` reports its lane route as `inert`. A release's notes, the lane policy's `releaseNotes`
location `docs/releases/`, take the pull request route, as
[the release step](../docs/INSTALL-RELEASE-REFERENCE.md#release-notes-template) says, and a change of them alone is
route `release-notes`: one primary pass. There is no turn-end gate. The local commit gate records canonical
fingerprints. Here installed copies are not tracked, except the ten files `scripts/gates/pointers.test.mjs` names:
stage the authored sources under `src/`, with the root copy of any of the ten whose source changes, and no other
installed copy. [shared-files](../src/.agents/skills/shared-files/SKILL.md#canonical-recording) owns the commit order
and recovery.

At install an existing shared file must be identical, including when a stopped install is finished. Release updates
verify the trusted previous release before replacing or removing shared files. Customer-owned files stay intact except for the bounded Codex configuration merge, exact stock index-row retirement and writing an absent lane policy in [the ownership table](../docs/INSTALL-INIT-REFERENCE.md#what-it-writes).

## Grounding

The [Architecture and Seams Map](../docs/ARCHITECTURE-AND-SEAMS.md) links each task to the modules, boundaries,
state locations and native capabilities it uses.

Authorities: official Claude Code and Codex documentation for runtime behaviour; Herdr's native manuals, read live from
the installed build with `hc --skill`, `herdr-app --skill`, `herdr-app commands` and, only while
[a core is already live](../src/.agents/skills/herdr-setup/SKILL.md#2-start-the-core-with-a-clean-environment),
`hc schema`, for terminals, agent sessions, windows and other machines; GitHub documentation for rulesets, Actions and
Projects; the vendored upstream source and its licence for vendored skills; the private capture record referenced in
[the extraction record](../docs/EXTRACTION-RECORD.md) for what the workflow must keep doing; `GLOSSARY.md` for terms.

## Conventions

| Convention | Fabraik |
|---|---|
| generated artifacts | `.agents/factory-manifest.json`, whose fingerprints the local commit gate records from the staged `src/` sources (a job whose Git hooks are off, as a Home job's are, runs that recorder itself, `node scripts/lib/factory-commit.mjs`, after staging and before committing); the installed layout is composed from `src/` by `scripts/gates/candidate.mjs` and never committed, except the ten retained root files |
| visual verification | The documentation rendering pilot uses the native preview at desktop and narrow widths, with changed interactions driven and current screenshots displayed inline, under [AGENTS.md](../AGENTS.md#review-and-visual-verification) and [resume](../src/.agents/skills/resume/SKILL.md#6-verify-and-review), including its accessibility review. The Queue panel and its Decisions, Floor, Board and Settings views are driven with [verify-fabraik-queue](skills/verify-fabraik-queue/SKILL.md); the documentation site keeps the native preview above. No browser rule file is installed |
| fixtures | Synthetic fixtures its tests build for themselves, and the captured runtime records in `scripts/lib/coordinator-fixtures.mjs`, as [Captured runtime records](../docs/TESTING-STRATEGY.md#captured-runtime-records) says |
| documentation routines | Active: the weekly retro is a cloud routine on the owner's account, run on Friday at 10:07 UTC in the environment `fabraik-weekly-retro`. Its manual is `docs/WEEKLY-RETRO.md` |
| before ready | None |

On Claude Code a job worktree lives in the root checkout's gitignored `.claude/worktrees/`, created by `git worktree
add`; on Codex it is the Codex-managed worktree or a sibling worktree beside the repository. A Fabraik job started
from the home keeps its worktree at the home's `worktrees/fabraik/<job>` on Claude Code or at
`projects/fabraik/.claude/worktrees/<job>` on Codex. Fabraik is the canonical repository and the only place a shared
file is authored; each consumer records its installed release in its own manifest.
