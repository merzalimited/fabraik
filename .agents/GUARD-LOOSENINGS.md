# Approved guard loosenings

This page is the one home of the guard loosenings the owner has approved. It belongs to the first standing security
guarantee in [AGENTS.md](../AGENTS.md#surfaces), Guard outcomes. Read it before changing or reviewing a guard. A section
name in quotation marks with no file named is a section of `AGENTS.md`.

A loosening's boundary is the exact text of its section in the subsystem file its ID links. A pointer locates a row and
never approves anything. Before judging code against a loosening, read its subsystem file. A boundary grants only what
it states. Test files are under `scripts/lib/`.

Each approved loosening has one index row and one `## L<n>` section in its subsystem file holding its exact boundary and test titles.
A new approval adds both under the next unused ID, and a boundary cites another loosening only by its ID.
Narrowing a loosening keeps its ID, row and section, with the section stating the narrower boundary. Retiring one removes both, once every boundary citing it states what it still needs; Git keeps the history.

## Subsystems

- [`git-delivery`](guard-loosenings/git-delivery.md): `block-unsafe-git` and delivery lanes
- [`herdr-process`](guard-loosenings/herdr-process.md): Herdr coordinator and process inspection
- [`settings-approvals`](guard-loosenings/settings-approvals.md): Settings, seats and approvals
- [`gates`](guard-loosenings/gates.md): Pre-push, Stop and CI gates
- [`review-holds`](guard-loosenings/review-holds.md): Review holds and merge evidence
- [`cleanup`](guard-loosenings/cleanup.md): Closeout cleanup and update removal
- [`chief`](guard-loosenings/chief.md): Chief and delegation
- [`cloud-review`](guard-loosenings/cloud-review.md): Cloud sessions and review runners

## Index

| ID | Subsystem | Pointer | PR / Card | Test files |
|---|---|---|---|---|
| [L1](guard-loosenings/settings-approvals.md#l1) | `settings-approvals` | Consumer seat settings, absences and other settings keys | Predates public history (60def4f) | None recorded |
| [L2](guard-loosenings/git-delivery.md#l2) | `git-delivery` | Administrator bypass of required checks on `main` | Predates public history (60def4f) | None recorded |
| [L3](guard-loosenings/cloud-review.md#l3) | `cloud-review` | Cloud build session and cloud routine GitHub identity | Predates public history (60def4f) | None recorded |
| [L6](guard-loosenings/gates.md#l6) | `gates` | Lint receipt reuse at pre-push and Stop | Predates public history (60def4f) | prepush.test.mjs, verify-green.test.mjs, run-log.test.mjs |
| [L7](guard-loosenings/gates.md#l7) | `gates` | Contract test requires every manifest entry in the canonical tree | Predates public history (60def4f) | contract test |
| [L8](guard-loosenings/settings-approvals.md#l8) | `settings-approvals` | Queue panel answers a coordinated job's permission prompts | Predates public history (60def4f) | owner-menu.test.mjs |
| [L9](guard-loosenings/git-delivery.md#l9) | `git-delivery` | Merge watch forwarding webhook and process ending | #873 | merge-watch.test.mjs |
| [L10](guard-loosenings/herdr-process.md#l10) | `herdr-process` | Herdr coordinator opens with no tool denied | #930, #936, #1211 | workflow-contract.test.mjs, coordinator-start.test.mjs, unsafe-git.test.mjs, review cases |
| [L11](guard-loosenings/settings-approvals.md#l11) | `settings-approvals` | Agents act unasked inside the project; `Ready when:` moves | #936 | unsafe-git.test.mjs, review cases |
| [L12](guard-loosenings/review-holds.md#l12) | `review-holds` | Codex primary fallback clears the routine review hold | #951 | merge-evidence.test.mjs |
| [L13](guard-loosenings/git-delivery.md#l13) | `git-delivery` | Herdr job merge route, `show-me-first` and pinned head | #967, #929, #935, #1042 | unsafe-git.test.mjs, merge-watch.test.mjs, workflow-contract.test.mjs, coordinator-delivery.test.mjs, coordinator-start.test.mjs, coordinator-runtime.test.mjs, board-cli.test.mjs, owner-queue.test.mjs |
| [L14](guard-loosenings/git-delivery.md#l14) | `git-delivery` | Herdr delivery passes an unknown settings key | #998 | coordinator-delivery.test.mjs |
| [L15](guard-loosenings/gates.md#l15) | `gates` | Stop treats lint exit 75 as could-not-verify | #1019 | verify-green.test.mjs |
| [L16](guard-loosenings/gates.md#l16) | `gates` | Workflow pin drift ignores CRLF versus LF | #1051 (folded into #1039) | workflow-pin.test.mjs |
| [L17](guard-loosenings/git-delivery.md#l17) | `git-delivery` | Windows delivery lane and workflow pin for Claude Code jobs | #1058 | coordinator-delivery.test.mjs, merge-watch.test.mjs, workflow-pin.test.mjs |
| [L18](guard-loosenings/settings-approvals.md#l18) | `settings-approvals` | Reviewers' `Agent` tool, limited to `explorer` | #928 | repo-invariants.test.mjs, handoff-check.test.mjs, codex-hook-adapters.test.mjs |
| [L19](guard-loosenings/review-holds.md#l19) | `review-holds` | Sign-off review hold cleared with Greptile on | #1131 | board-cli.test.mjs, unsafe-git.test.mjs |
| [L20](guard-loosenings/git-delivery.md#l20) | `git-delivery` | Delivery-lane receipt archiving | #1108 | delivery-lane-contract.test.mjs, fabraik-installation.test.mjs |
| [L21](guard-loosenings/review-holds.md#l21) | `review-holds` | Sign-off review hold cleared with Greptile off | #1147 | board-cli.test.mjs, unsafe-git.test.mjs |
| [L22](guard-loosenings/settings-approvals.md#l22) | `settings-approvals` | Seat policy admits a costliest model on any seat | #1157 | check-agents.test.mjs |
| [L23](guard-loosenings/review-holds.md#l23) | `review-holds` | Upstream finding on the canonical board holds no merge | #1117 | merge-evidence.test.mjs, review cases |
| [L24](guard-loosenings/cleanup.md#l24) | `cleanup` | Update removes the stock workflow guide row | #1182 | fabraik-installation.test.mjs |
| [L25](guard-loosenings/git-delivery.md#l25) | `git-delivery` | Run session publishes in any ordinary shape | #1201 | unsafe-git.test.mjs |
| [L26](guard-loosenings/git-delivery.md#l26) | `git-delivery` | Run job readies or merges another pull request in its repository | #1201 | unsafe-git.test.mjs |
| [L27](guard-loosenings/git-delivery.md#l27) | `git-delivery` | Git guard reads only plainly written commands | #1201 | unsafe-git.test.mjs |
| [L28](guard-loosenings/gates.md#l28) | `gates` | Pre-push runs lint only | #1201 | prepush.test.mjs |
| [L29](guard-loosenings/settings-approvals.md#l29) | `settings-approvals` | Handoff hook skips the architect handoff format | #1201 | handoff-check.test.mjs |
| [L30](guard-loosenings/settings-approvals.md#l30) | `settings-approvals` | Handoff hook admits a caller with unreadable seat type | #1201 | handoff-check.test.mjs |
| [L31](guard-loosenings/settings-approvals.md#l31) | `settings-approvals` | Handoff hook admits strict-tdd without a recorded red | #1201 | handoff-check.test.mjs, codex-hook-adapters.test.mjs |
| [L32](guard-loosenings/settings-approvals.md#l32) | `settings-approvals` | Builder handoff required fields | #1201 | handoff-check.test.mjs |
| [L33](guard-loosenings/gates.md#l33) | `gates` | Deleted instruction-wording and allow-list tests | #1201 | workflow-contract.test.mjs, settings-policy.test.mjs |
| [L34](guard-loosenings/gates.md#l34) | `gates` | Removed pre-intake hook check and push probe | #1201 | pre-approved-run.test.mjs |
| [L35](guard-loosenings/cleanup.md#l35) | `cleanup` | Closeout forced worktree removal after merged proof | #946 | closeout-cleanup.test.mjs |
| [L36](guard-loosenings/settings-approvals.md#l36) | `settings-approvals` | Board commands serve every listed home project | #1121 | board-move.test.mjs, board.test.mjs |
| [L37](guard-loosenings/git-delivery.md#l37) | `git-delivery` | Home job readies and merges its project's pull request | #1285 | unsafe-git.test.mjs, workflow-contract.test.mjs |
| [L38](guard-loosenings/settings-approvals.md#l38) | `settings-approvals` | `Write` tool on six planning and review seats | #1290 | repo-invariants.test.mjs |
| [L39](guard-loosenings/review-holds.md#l39) | `review-holds` | Antigravity Claude review fallback | #1293 | merge-evidence.test.mjs, board-cli.test.mjs, owner-queue.test.mjs |
| [L40](guard-loosenings/cleanup.md#l40) | `cleanup` | Ordinary worktree removal with ignored entries | #1286 | closeout-cleanup.test.mjs |
| [L41](guard-loosenings/cleanup.md#l41) | `cleanup` | Sweep removes an orphan Codex outer folder | #1286 | closeout-cleanup.test.mjs |
| [L42](guard-loosenings/cleanup.md#l42) | `cleanup` | Sweep ends a finished job's watch and deletes its webhook | #1286 | closeout-cleanup.test.mjs |
| [L43](guard-loosenings/cleanup.md#l43) | `cleanup` | Home sweep removes a finished job's temporary entries | #1286 | closeout-cleanup.test.mjs |
| [L44](guard-loosenings/cloud-review.md#l44) | `cloud-review` | Native Windows review pairs and dropped account hardening | #1311 | review-pair.test.mjs |
| [L45](guard-loosenings/gates.md#l45) | `gates` | Private identities removed from name-test data | #1022, #1124 | None recorded |
| [L46](guard-loosenings/review-holds.md#l46) | `review-holds` | Claude Code fallback for a Codex outage | #95 | merge-evidence.test.mjs |
| [L47](guard-loosenings/herdr-process.md#l47) | `herdr-process` | Root update advances past a settled Linux Claude job | #80, #108 | coordinator.test.mjs, coordinator-home-follow.test.mjs |
| [L48](guard-loosenings/herdr-process.md#l48) | `herdr-process` | Coordinator sweep passes a foreign-space orphan terminal | #82 | coordinator-sweep-orphans.test.mjs |
| [L49](guard-loosenings/herdr-process.md#l49) | `herdr-process` | Root update advances past a settled Windows Claude job | #107 | coordinator.test.mjs |
| [L50](guard-loosenings/herdr-process.md#l50) | `herdr-process` | Home root update past sandboxed or non-dumpable children | #160 | coordinator-home-follow.test.mjs |
| [L51](guard-loosenings/git-delivery.md#l51) | `git-delivery` | Tier 2 settings push to `main` by administrator bypass | PR #211, #776 | lane-settings.test.mjs, lane-fabraik.test.mjs, settings-save.test.mjs, workflow-contract.test.mjs |
| [L52](guard-loosenings/herdr-process.md#l52) | `herdr-process` | Codex hook preflight binds the app-server by readable evidence | #307, PR #336 | coordinator-runtime.test.mjs |
| [L53](guard-loosenings/herdr-process.md#l53) | `herdr-process` | Codex job process proof by readable evidence | #307, PR #336 | codex-hook-adapters.test.mjs, coordinator-runtime.test.mjs, coordinator-home.test.mjs |
| [L54](guard-loosenings/herdr-process.md#l54) | `herdr-process` | Resuming a Home Codex job whose tab Herdr removed | #89 | coordinator-home.test.mjs |
| [L55](guard-loosenings/gates.md#l55) | `gates` | Required check fast path for `inert` changes | #351 | ci-gate.test.mjs |
| [L56](guard-loosenings/review-holds.md#l56) | `review-holds` | `owner-approved` reviewer fallback cause | #168 | merge-evidence.test.mjs, board-cli.test.mjs |
| [L57](guard-loosenings/review-holds.md#l57) | `review-holds` | Owner deferral approval follows a rebase | #393 | merge-evidence.test.mjs, unsafe-git.test.mjs |
| [L58](guard-loosenings/settings-approvals.md#l58) | `settings-approvals` | Queue panel pick records a settings approval | #393 | herdr-queue-approvals.test.mjs |
| [L59](guard-loosenings/gates.md#l59) | `gates` | Required check notes route for release notes | #419 | ci-gate.test.mjs |
| [L60](guard-loosenings/herdr-process.md#l60) | `herdr-process` | Codex child thread passes the Home binding guard | card 437, PR #444 | codex-hook-adapters.test.mjs, workflow-contract.test.mjs |
| [L61](guard-loosenings/herdr-process.md#l61) | `herdr-process` | Restricted floor for an unproven home Codex caller | #460 | unsafe-git.test.mjs, workflow-contract.test.mjs |
| [L62](guard-loosenings/review-holds.md#l62) | `review-holds` | `setting-approved` reviewer fallback cause | #406 | merge-evidence.test.mjs, board-cli.test.mjs, owner-queue.test.mjs |
| [L63](guard-loosenings/cloud-review.md#l63) | `cloud-review` | Direct reviewer shell policy admits `npm_config_ignore_scripts` | #434 | review-pair.test.mjs |
| [L64](guard-loosenings/chief.md#l64) | `chief` | Chief answers listed ordinary job checkpoints | #464 | herdr-queue-chief.test.mjs, owner-menu.test.mjs |
| [L65](guard-loosenings/review-holds.md#l65) | `review-holds` | Deferral approval clears disclosed testing-gap lines | #486 | merge-evidence.test.mjs, unsafe-git.test.mjs |
| [L66](guard-loosenings/gates.md#l66) | `gates` | Name scan admits `supabase test db` | #509, PR #537 | repo-invariants.test.mjs |
| [L67](guard-loosenings/review-holds.md#l67) | `review-holds` | Owner approval of testing gaps with nothing deferred | #522 | merge-evidence.test.mjs, unsafe-git.test.mjs, board-cli.test.mjs, owner-queue.test.mjs, herdr-queue-approvals.test.mjs, owner-menu.test.mjs |
| [L68](guard-loosenings/review-holds.md#l68) | `review-holds` | Review fingerprint ignores trailing empty lines | #532 | merge-evidence.test.mjs |
| [L69](guard-loosenings/git-delivery.md#l69) | `git-delivery` | Unprompted `gh pr ready` and `gh pr merge` allow-list entries | Predates public history (60def4f) | unsafe-git.test.mjs |
| [L70](guard-loosenings/gates.md#l70) | `gates` | Script-suite baseline carry on pull request routes | #550 | job-evidence.test.mjs, review-pair.test.mjs |
| [L71](guard-loosenings/gates.md#l71) | `gates` | Starter workflow fast path for `inert` changes | #377 | ci-gate.test.mjs |
| [L72](guard-loosenings/git-delivery.md#l72) | `git-delivery` | macOS delivery lane and version-named Claude Code identity for a fresh start and delivery | #33 | coordinator-delivery.test.mjs, coordinator-start.test.mjs, coordinator-forward.test.mjs, delivery-lane-contract.test.mjs |
| [L73](guard-loosenings/herdr-process.md#l73) | `herdr-process` | Pinned Codex job resume after the Home advances, and queue withdrawal under drift | #25 | coordinator-home.test.mjs, merge-watch.test.mjs |
| [L74](guard-loosenings/cloud-review.md#l74) | `cloud-review` | A coordinated job's direct Codex review reads its seat and adapter from its snapshot | #606 | review-pair.test.mjs |
| [L75](guard-loosenings/herdr-process.md#l75) | `herdr-process` | Root update advances past a settled Linux Codex job | #607 | coordinator.test.mjs, coordinator-codex-follow.test.mjs, coordinator-home-follow.test.mjs |
| [L76](guard-loosenings/review-holds.md#l76) | `review-holds` | Malformed approval status at HEAD no longer stops a carried deferral | #702 | merge-evidence.test.mjs, unsafe-git.test.mjs |
| [L77](guard-loosenings/git-delivery.md#l77) | `git-delivery` | Commit, branch and switch in the root checkout of a repository Fabraik does not manage | #704 | checkout-context.test.mjs, unsafe-git.test.mjs |
| [L78](guard-loosenings/chief.md#l78) | `chief` | Chief answers one fixed Repair-stop trim per job | #636 | herdr-queue-chief.test.mjs, owner-menu.test.mjs |
| [L79](guard-loosenings/cleanup.md#l79) | `cleanup` | Job startup records the checkout witness | #514 | workflow-contract.test.mjs |
| [L80](guard-loosenings/chief.md#l80) | `chief` | Chief accepts eligible Claude Code testing gaps at the exact head | #490 | herdr-queue-chief.test.mjs, owner-queue.test.mjs, merge-evidence.test.mjs, unsafe-git.test.mjs, owner-menu.test.mjs |
| [L81](guard-loosenings/chief.md#l81) | `chief` | Chief approves tracked Claude Code deferrals at the exact head | #701 | herdr-queue-chief.test.mjs, owner-queue.test.mjs, merge-evidence.test.mjs, owner-menu.test.mjs |
| [L82](guard-loosenings/settings-approvals.md#l82) | `settings-approvals` | The dispatching machine's Queue panel answers a worker job's asks | #578 | herdr-queue-menus.test.mjs |
| [L83](guard-loosenings/git-delivery.md#l83) | `git-delivery` | A placed job publishes with its inherited github.com host | #763 | coordinator-home.test.mjs |
| [L84](guard-loosenings/chief.md#l84) | `chief` | Chief accepts explicitly marked Claude Code deferrals without a ticket | #762 | job-evidence.test.mjs, herdr-queue-chief.test.mjs, owner-queue.test.mjs, merge-evidence.test.mjs |
| [L85](guard-loosenings/chief.md#l85) | `chief` | Line feeds in the question text of a Class-B ask | #811 | herdr-queue-chief.test.mjs, owner-menu.test.mjs |
| [L86](guard-loosenings/chief.md#l86) | `chief` | Chief answers by header class, with two extra-pass answers and Backlog filing | #823 | herdr-queue-chief.test.mjs, owner-menu.test.mjs |
| [L87](guard-loosenings/herdr-process.md#l87) | `herdr-process` | An automatic round advances past a change of `defaultJobRuntime` alone | #776 | coordinator-start.test.mjs, coordinator-forward.test.mjs |
| [L88](guard-loosenings/herdr-process.md#l88) | `herdr-process` | A worker Home equivalent to the reviewed commit, and a narrower Home update hold | #817 | coordinator-home-enrollment.test.mjs, coordinator-home.test.mjs, coordinator-home-follow.test.mjs, board-claim.test.mjs |
