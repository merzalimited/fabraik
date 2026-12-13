# Issue tracker

The tracker and triage vocabulary that the vendored intake skills (`to-spec`, `wayfinder`, `prototype`) expect to
have been provided. The `to-tickets` skill owns how an issue is filed; this document maps the upstream vocabulary
onto it.

## The tracker

- GitHub Projects is the only supported tracker. The last versions of the Jira, Linear, Azure Boards and Local
  Markdown trackers, with their commands and guides, are kept at Fabraik's Git tag `archive/multi-tracker-2026-12`,
  the recovery pointer for an installation that needs one; a board configuration or init answer naming one of them is
  refused with that tag's name.
- Issues are GitHub Issues on `merzalimited/fabraik`, reached through `gh`. Planned work is on the private
  Merza Limited Fabraik Project 5, read with `node scripts/board.mjs`.
- An issue joins the board with `node scripts/board-add.mjs <issue> <Status> <Workstream>`, the Status chosen as
  `to-tickets` step 6b says and the Workstream by the [Workstream convention](#workstream-convention).
- Labels come only from the repository's existing set (`gh label list`); a skill never creates one. Unless
  `scripts/lib/board-config.mjs` exports `KIND_TYPES`, every issue carries exactly one kind label, the one
  `KIND_LABELS` in `scripts/lib/board-config.mjs` records for its kind,
  chosen as `to-tickets` step 6a says and checked by `scripts/verify-issue-publish.mjs` at step 8, and the `area:`
  labels that fit. The kind labels are GitHub's default label names, with `task` and `epic` added because the
  defaults have neither; a repository creates those two labels once. The one other label a skill relies on is
  `show-me-first`, which the owner sets on a card to hold it for a look before it merges, and removes to let a Herdr job
  merge it, as [merge-on-evidence](../.agents/skills/resume/references/merge-on-evidence.md) says; a repository creates it once, with
  `gh label create show-me-first`.
- A repository owned by an organisation may record kind as a native issue type by exporting `KIND_TYPES` from
  `scripts/lib/board-config.mjs`, as [the install guide](INSTALL.md#record-kind-as-a-native-issue-type) says. An issue
  there carries the type that map records for its kind, set with `gh issue create --type` as `to-tickets` step 6a says,
  and no label `KIND_LABELS` records; the board read, the epic rules and `scripts/verify-issue-publish.mjs` judge the
  type. Fabraik records issue kinds with labels.
- Blockers and parents are GitHub's built-in links, never body text. Add a blocker with
  `gh issue edit <issue> --repo <owner>/<repo> --add-blocked-by <n>` and a parent through `to-tickets` step 6c.

During the cutover, verify the board target from the public checkout before filing issues. Pass the intended
repository with `--repo <owner>/<repo>` to GitHub issue and label commands. Use the Workstream convention and native GitHub links for
public dependencies. Keep sensitive planning and private dependency records in private records with verified access.
Publish issue text only after the owner approves its exact sanitized wording.

## Further exceptions to the to-tickets approval gate

A proposal the weekly retro files under [WEEKLY-RETRO.md](WEEKLY-RETRO.md). It skips the step 4 approval
gate because a proposal is never agreed work: the owner picks it at work-pick or closes it as not planned.

A qualified sweep findings source under [DOC-SWEEP.md](DOC-SWEEP.md#findings-issue) is the other approved exception.
That manual owns its issue shape and permissions. It is evidence for next-day triage, not pickable planned work,
and uses the report format there rather than the planned-work template.

## Weekly retro

The retro entry, which [WEEKLY-RETRO.md](WEEKLY-RETRO.md) reads before it files anything:

- **Labels.** Exactly one kind label. A proposal whose chosen fix is a sentence in a document, or removes, shrinks
  or consolidates document text alone, takes the docs kind label. Every other proposal takes the task kind label,
  one that also names a sentence for removal included. No `area:` label: the session that plans the card adds the
  ones that fit.
- **Issue body sections.** None to fill: Fabraik adds no section to the `to-tickets` template's own.
- **Routing line.** `Workstream: Platform`. The next local session completes the card with
  `node scripts/board-add.mjs <issue> Backlog Platform`.

## Workstream convention

The Workstream options are the `ROUTING_OPTIONS` in `scripts/lib/board-config.mjs`. A change to what the workflow
does for the people using it goes to **Product**; licences, pricing, release notices and launch material go to
**Go-to-market**; Fabraik's own repository tooling and continuous integration go to **Platform**.

## Issue body sections

Fabraik adds no section to the `to-tickets` template's own.

## Triage labels

This repository has no triage labels: an issue's board Status is its triage state, and no triage label is ever
applied.

| Upstream label | Here |
|---|---|
| `ready-for-agent` | None: a spec is a parent, not a work order. It is carded in `Backlog`, leaves it only on the owner's word, and is never picked; the build cards `to-tickets` cuts from it are what is picked. |

## When a skill says "publish to the issue tracker"

`to-spec` publishes its spec as one issue labelled with the epic kind label and its `area:` labels, through `to-tickets` steps 4,
6a, 6b and 8, the owner's approval at step 4 included; the body is the spec template. It is carded in `Backlog`
and leaves it only on the owner's word, as the `resume` skill says under "1. Find where things stand". The owner decomposes it with `/to-tickets`, whose slices, linked to it as sub-issues, carry the
acceptance criteria and are the cards picked at work-pick.

## Wayfinding operations

Used by `wayfinder`. This repository has no `wayfinder:` labels; the map and ticket types are carried as below.

- **Map**: one issue labelled with the epic kind label and its `area:` labels, carded in `Backlog` under its Workstream, its
  body wayfinder's map body. The board's epic rules fit it: an open map whose tickets are all closed is reported
  as drift, which is wayfinder's "done", so the map is closed.
- **Ticket**: an issue labelled with the task kind label, titled `<Type>: <question>` with Type one of Research, Prototype,
  Grilling or Task, linked to the map as a sub-issue through `to-tickets` step 6c, and carded in `Backlog` under the
  map's Workstream; carded with `node scripts/board-add.mjs <ticket> Backlog <Workstream>`. A ticket stays in
  `Backlog`, claimed or not, unless the owner's word moves it, and in any column is worked only through `wayfinder` on
  its map, never as a job.
- **Blocking**: `gh issue edit <ticket> --add-blocked-by <blocker>`, in a second pass once every ticket exists.
  Open blockers:
  `gh api --paginate repos/merzalimited/fabraik/issues/<ticket>/dependencies/blocked_by --jq '.[] | select(.state == "open") | .number'`.
- **Verify the chart**: before charting stops, read back every sub-issue of the map and every blocker of each
  ticket, unfiltered (the blocker query above and the frontier query below, each with `--jq '.[].number'`), and
  compare them with the tickets and edges created; a missing link is added before the session stops.
- **Frontier query**: the map's open, unassigned sub-issues in map order,
  `gh api --paginate repos/merzalimited/fabraik/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0) | .number'`,
  less any with an open blocker; the first wins.
- **Claim**: `gh issue edit <ticket> --add-assignee @me`, the session's first write. Every claim is made by the
  same account, so a session cannot tell an abandoned claim from a live one: loading the map also lists its open,
  assigned tickets (the frontier query with `(.assignees | length) > 0`), and one is released with
  `gh issue edit <ticket> --remove-assignee @me` only after the owner confirms no session holds it.
- **Resolve**: `gh issue comment <ticket> --body "<answer>"`, then `gh issue close <ticket>`, then a context pointer
  (gist and link) appended to the map's Decisions so far.

## Throwaway branches and prototypes

`wayfinder` research and `prototype` capture their work on a throwaway branch (`research/<name>`,
`prototype/<name>`). That branch lives in its own worktree, where the runtime keeps job worktrees (`AGENTS.md`,
Runtime notes), cut from `origin/main`, never in the root checkout or on a job branch. It is committed locally and
never pushed, so the pointer on the issue names the local branch.

A prototype is written by a builder seat through the builder handoff in construction mode `preservation`. Its
focused check is the one that shows the shared files untouched,
`node --test --test-name-pattern="source files|every manifest entry matches the file on disk" scripts/lib/repo-invariants.test.mjs scripts/lib/workflow-contract.test.mjs`,
and the session, not the builder, runs `npm run test:scripts` at convergence, because the builder charters forbid a
builder the full suite. It lives outside `src/` and outside every installed shared path. The verdict is recorded on
the issue, and a validated decision reaches `src/` only through an ordinary job.
