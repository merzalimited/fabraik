# Fabraik

Fabraik is the shared workflow AI agents build software under, authored in this repository and copied into each
repository that uses it. This glossary defines the terms for how its files are authored, installed and distributed.

## Language

### Files and where they live

**Shared file**:
A file the manifest lists. The canonical repository authors it, and every consumer carries an identical copy, except
for a seat setting value its seat settings file names.

**Shared region**:
The text of `AGENTS.md` between its `factory-shared` markers, the only part of that file that is shared.

**Product tail**:
The text of `AGENTS.md` after the shared region, where a repository states its own Product, Hard constraints,
Architecture seams and Surfaces.

**Profile file**:
`.agents/REPOSITORY.md`: where a repository writes down the rest of its profile, under Product, Architecture seams,
Grounding and Conventions. It is the repository's own file and is never shared.

**Manifest**:
The record of shared files, their fingerprints and canonical repository, with an optional installed-release record
in a consumer identifying its release baseline.

**Source**:
The authored original of a shared file, under `src/` at the same relative path as its installed copy. The one exception
is a skill's `.claude/skills/` copy, which has no source of its own: its bytes come from the skill's `.agents/skills/`
source.

**Installed copy**:
A shared file at its installed path at the repository root, the copy this repository's own sessions run.

**Drift**:
A difference between a shared file's source, its installed copy and its fingerprint in the manifest. A seat setting
value a consumer's seat settings file names is not drift. The test suite refuses drift.

### Repositories and distribution

**Canonical repository**:
The repository the manifest names as `canonical`, the only place a shared file is authored. That is Fabraik.

**Consumer**:
A repository carrying a manifest-pinned copy of the shared workflow, installed or updated from a named release. The
manifest and shared region call it an adopter.

**Pinned copy**:
The shared files a consumer holds at the canonical bytes identified by its manifest, with permitted seat-setting
overrides. The pin changes only through a named-release update.

**Release update**:
A run of `node scripts/fabraik.mjs update {{TAG}}` against a consumer's worktree, where `{{TAG}}` is the release's tag.
It moves the consumer's shared files to that release's bytes and records the release in its manifest.

**Profile**:
The facts one repository declares for itself around the shared files. They are the gates it fills, the routines it
runs, the checks it requires, its product tail and its profile file.

### Agents and enforcement

**Seat**:
A named agent role with a narrow charter, defined under `.claude/agents/` and `.codex/agents/`. Every subagent runs as
one.

**Seat settings file**:
A consumer's own committed file naming the seats whose model, effort or turn limit it overrides, and the values. The
manifest never lists it; the head of `scripts/lib/seat-settings.mjs` gives its path and schema. It may also name the
runtimes the repository runs. It may turn on the owner's plan approval, the Greptile add-on and the Herdr
add-on, and set when finished work waits for the owner. It may turn the documentation sweep off. Where both runtimes run, it may record the
owner's standing authorization for cross-family review.

**Greptile add-on**:
The optional external review of a `sign-off` tier change by Greptile, an outside review service. It is off unless a
repository's settings file holds `"greptile": true`. A repository with it off carries none of its three files. The
canonical repository is the exception: its root keeps every shared file because installs copy from it.
Shared text calls it the external review add-on.

**Herdr add-on**:
The optional setup for running a repository's work in Herdr, a terminal app. It includes the queue panel, which shows
in Herdr what the owner's agents wait on. It is off unless a repository's settings file holds `"herdr": true`. A
repository with it off carries none of its files. Those files are the `herdr-setup` skill and its `.claude/skills/`
copy, the queue panel under `.agents/herdr/`, the queue reader, the coordinator and its cap
lock, the weekly local retro, and their tests.

**Herdr coordinator**:
The session that, where the Herdr add-on is on, takes startable `Ready` cards in board order with no pick and opens each job in its own Herdr tab.

**Class-B checkpoint**:
A job question whose every tab is a bounded engineering checkpoint of a listed kind, or the `B extra pass` template
alone, that the home's Chief may answer with a rationale while the owner has opened a time-boxed Chief delegation
window. Every other question is Class A and waits for the owner, and a Chief answer is never a gate's yes. The `resume` skill's owner answer reference owns the rules.

**Documentation sweep**:
The weekly routine that repairs drift in existing documentation pages and reports what it cannot repair; its day-after triage chooses what to act on.

**Decision card**:
The short message that asks the owner for push authorisation, with its sentences copied from the pull request body. It
holds what changes, the screenshot, what a yes accepts, the risk and the checks. It also holds a link to the full
write-up and the question. It is not the board's card.

**Direct route**:
Delivery straight to `main` with no pull request, for a change the repository's `scripts/gates/pre-push-main` admits whole.

**Wording-only change**:
A change that touches no code, test, hook, guard or setting, and whose every replacement sentence the reviewed plan fixes word for word; the session edits it itself.

**Mechanical change**:
A change with strong verification and no judgment left, as the light builder's charter defines it. The session makes it itself when two more things hold. It touches only files the session has already read in the job, and one run of the slice's check proves it. The `resume` skill's build rule says who makes any other change.

**Pre-approved run**:
A run the owner launches, which takes the open cards in `Ready` that are not suggested cards, top first. It builds each
in a fresh session and merges it on its evidence with no yes at push authorisation, unless a wait reason holds. It stops
when no eligible card or active work remains. On Claude Code, the owner sends `Start a pre-approved run.` to start it.
On Codex, the owner starts the run in the Codex app at the repository root; each card runs in its own visible chat.
The run is available only where the settings file on the
fetched `main` sets `waitForOwner` to `on-screen` or `when-needed` and cards are GitHub issues. For a command written plainly, the
guard admits its sessions' push and draft, and their ready mark and merge only where no wait reason holds. It admits
them only for each session's own job branch and pull request, in the repository the session fetches from and into its
default branch.

**Wait reasons**:
The reasons that hold finished work for the owner's yes: `check`, `screenshot`, `beyond-card`, `sign-off`,
`hard-to-undo`, `on-screen` and `show-me-first`. `node scripts/board.mjs --waits`, given a card number,
judges them from that card's saved write-up and its marker on the board. Work none of them holds merges on its
evidence while the settings file sets `waitForOwner` to `on-screen` or `when-needed`. At `always`, which a missing file
or key also means, every card waits. The `resume` skill's merge-on-evidence reference owns what
each reason means.

**`show-me-first` marker**:
A board marker that holds one card's finished work for the owner; removing it is the owner's yes for a job a Herdr coordinator started.

**Needs owner**:
A card held for the owner while any of its comments begins `Needs owner:`, whoever posted it. It stays parked in
`Backlog`, and work-pick never offers it as a candidate. A pre-approved run holds a card it cannot build without the owner, or
parks a job whose question needs the owner. Only the owner's own message returns it, by rewriting the comment to begin
`Returned:`.

**Batch review**:
The owner can ask to see what is waiting, and answers each presented job in turn. A yes
delivers that job, and a no parks it with the owner's reason. The `resume` skill owns the steps.

**Suggested card**:
A card whose title begins `Proposed: `, held until the owner's own answer. A yes removes the prefix, and a no closes
the card with the prefix kept.

**Recorded default**:
The canonical value of a seat setting a consumer overrides, kept in that consumer's manifest under `seatDefaults`. With
it, the check restores the shared bytes and compares them with the fingerprint.

**Skill**:
The owner of a workflow's steps, written under `.agents/skills/` with a byte-identical copy under `.claude/skills/`.

**Hook**:
A program a runtime or the version-control system runs on an event, which owns what must never happen.

**Guard**:
A hook, permission rule or ruleset that refuses an action.

**Gate**:
An optional check a repository supplies under `scripts/gates/`, which a shared hook runs when the file exists. The
owner decisions, work-pick, push authorisation and the optional plan approval, always carry the name owner gates.

## Where to go next

- [The software factory](workflow/AI-WORKFLOW.md), the guide's front page, shows where these terms meet in the workflow.
- [How shared files travel](workflow/AI-WORKFLOW-runtimes.md#how-shared-files-travel) follows a shared file from its
  source to a consumer.
- [The document index](docs/README.md) names each manual and record.
