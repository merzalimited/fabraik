---
description: How Fabraik was extracted, what it carried, what its setup verified and where the working standards live.
---

# Extraction record

This record says where Fabraik's files came from and what happened to every source the capture
record names. It also says how Fabraik's profile differs from the repository it was extracted from and what has not
been verified. Last, it says where each rule of the owner's working standards lives.

## Source and capture

- **Source.** Fabraik started from one commit in a private dashboard repository. Earlier file history remains with the
  source repository.
- **Capture record.** The original capture classifies the shared workflow's baseline entries. Ask the operator for
  that private record when you need the source identity or file-level provenance.
- **Changed from the source:** two shared files differ from the seed commit on purpose,
  `scripts/lib/sweep-scope.mjs` (git history) and `scripts/lib/sweep-scope.test.mjs` (git history). The check on the documentation sweep's
  links leaves its own sources out of the search that decides which destinations the repository already uses.
  Fabraik also tracks those sources under `src/`, so the exclusion covers a copy in any folder. Every other
  shared file is byte-identical to the source.

For files Fabraik carries, the table gives the path in this repository. It describes other files by name or purpose.

## Dispositions

| Group | Disposition |
|---|---|
| All 217 manifest entries at the seed commit | Carried. Installed at the root, with source under `src/` except for the 40 skill mirrors at the root only. The capture appendix gives their codes and counts 202 entries at its baseline. The 18 added skill files, `sweep-scope-evaluate.mjs` and `WEEKLY-RETRO.md` listed later, less the 5 removed entries, make 217. The source and capture section names the two files changed from their seed bytes. |
| 38 entries whose hash changed since the capture baseline | Carried at their seed bytes; the capture record's code for each stands. |
| 18 added skill files (`domain-modeling/GLOSSARY-FORMAT.md`; `retro/SKILL.md`, `retro/agents/openai.yaml`; `writing-for-agents/SKILL.md`, `SKILL-MECHANICS.md`, `agents/openai.yaml`; each in `.agents/skills`, `.agents/upstream/mattpocock-skills`, `.claude/skills`) | Carried as V1 (vendored source, exact copies, attribution). The code is assigned here by analogy, because the capture record predates them. |
| Added `scripts/lib/sweep-scope-evaluate.mjs` (git history) | Carried as O1 (documentation sweep support), by the same analogy. |
| Added `docs/WEEKLY-RETRO.md` | Carried as a shared routine manual beside O1. The capture record does not mention it. |
| 5 removed entries (`domain-modeling/CONTEXT-FORMAT.md` in three places; `writing-great-skills/SKILL.md` in two) | Not carried. The source removed them from the shared workflow before extraction in the same commit that added the files in the preceding rows. This record does not establish equivalence between the removed and added files. |
| `scripts/lib/board-config.mjs` | Fabraik's own counterpart (F5): own board number and repository name. |
| `scripts/doc-lint.mjs`, `scripts/lib/doc-lint.mjs`, `scripts/lib/doc-lint.test.mjs` | Fabraik's own counterpart (F8): logic verbatim, policy constants Fabraik's. Two shared tests import and copy these files, so they are a required dependency. |
| `.github/workflows/tests.yml`, `scripts/lib/ci-gate.test.mjs` | Fabraik's own counterpart (F7): the required `test` check, draft handling, lint, script suite and Windows hook lane; no application lanes. |
| `scripts/lib/sweep-scope-workflow.test.mjs` (git history) | Fabraik's own counterpart, outside the manifest. One assertion checks that no production dependency has an install script. Every other test is verbatim apart from skipping where the sweep is off. |
| `scripts/lib/sweep-scope-live.test.mjs` (git history) | Fabraik's own counterpart. It pins Fabraik's may-edit and never-edit lists and skips where the sweep is off. The diagram cases stayed with the source repository. |
| `scripts/lib/repo-invariants.test.mjs` | Fabraik's own counterpart. It carries the line-ending case without exceptions, the two `node_modules` ignore cases, the two source tests and the scan for names no shared file may carry. These tests run independently of the source repository's helper library. |
| `package.json`, `package-lock.json`, `eslint.config.mjs`, `.gitignore`, `.gitattributes` | Fabraik's own counterparts. |
| `stop`, `pre-commit`, `gates.test.mjs` | Stayed with the source repository to enforce and test the dashboard build. Fabraik carried the shared optional hooks and their tests. Fabraik supplies no turn-end gate. Its local commit gate records canonical fingerprints under [the sync instructions](../src/.agents/skills/shared-files/SKILL.md#canonical-recording). |
| `scripts/gates/pre-push-main`, `.agents/lane-policy.json`, `scripts/lib/lane-fabraik.test.mjs` | Fabraik's own counterparts. The gate is the starter gate. The policy admits only settings saves and setting-only seat changes directly and names `docs/releases/` as release notes. The test pins Fabraik's routes and the retired hand lists. The three files stay outside the manifest and `src/` so a release update preserves the adopter's own gate and policy. |
| `node-floor.mjs` | Stayed with the source repository. No shared file imports it, and none of the carried tests lists a directory recursively. Fabraik declares the same floor in `package.json`. |
| `merge-generated.mjs`, the `merge.generated` driver and product-specific `.gitattributes` rules | Stayed with the source repository as dashboard build wiring. |
| `playwright.rules` | Stayed with the source repository. Fabraik's script suite starts no browser. See the [repository profile](../.agents/REPOSITORY.md#conventions) for current visual verification. |
| Product build, vendor, Rust, changelog, price-watch and history scripts and tests, product tools, deployment workflows and setup actions | Stayed with the source repository. The capture excluded product code. |
| Product-specific rules and skills | Stayed with the source repository. Fabraik retained support for scoped rules under `.claude/`. |
| Standalone workflow diagram | Not carried. `workflow/AI-WORKFLOW.md` and its topic pages contain the diagrams next to the text they explain. |
| Product workflow provenance and research records | Stayed with the source repository. The capture excluded them, and no shared file refers to them. |
| The eight fixed product documents | Fabraik's own versions, as the next table gives them. |

The eight documents the shared workflow expects every repository to have:

| Document | Fabraik's version |
|---|---|
| `docs/CODING-STANDARDS.md` | Adapted from the source standards with the dashboard material removed. |
| `docs/TESTING-STRATEGY.md` | Adapted from the source strategy, with Fabraik's own evidence routes and suite coverage. |
| `docs/DESIGN-SYSTEM.md` | Scoped tokens and component patterns for the one-page documentation rendering pilot |
| `docs/ISSUE-TRACKER.md` | Adapted for Fabraik's repository and routines. The weekly retro entry is Fabraik's own. |
| `docs/DOC-SWEEP.md` (git history), `docs/SWEEP-TRIAGE.md` (git history) | Adapted from the source manuals with Fabraik's scope table. |
| `GLOSSARY.md`, `docs/README.md` | New: Fabraik's terms and Fabraik's document index |

## Working standards

The working standards live outside the repository. The table records each topic, its classification and coverage
at the extraction baseline, its rule's home and the action taken. Codes G01 to G31 identify the entries in the
private audit. Bullets 9 and 12 and the Windows section were added after that audit and have no code.

Class: F is a factory invariant, C is a project or owner choice, and P is a personal preference kept out of the
repository. Coverage is `covered` when the baseline home already held the rule, `partial` or `none` for gaps the
extraction closed, and `not applicable` for personal preferences. Action is `no change` when the home already held
the rule and `close` when the extraction added it.

| # | Audit | Class | Coverage at the baseline | Home | Action |
|---|---|---|---|---|---|
| 1 | G01: explain decisions at the owner's level of experience | P | not applicable | Personal; AGENTS.md plain-language decisions partly | keep personal |
| 2 | G02: surface useful risks/options without unrequested implementation | F | covered | AGENTS.md owner gates; architect charter | no change |
| 3 | G03: give a reasoned recommendation rather than an exhaustive menu | P | not applicable | Personal; architect "recommend one" for plans | keep personal |
| 4 | G04: retain all worthwhile alternatives instead of silently pruning them | P | not applicable | Personal | keep personal |
| 5 | G05: avoid speculative mechanisms and impossible-case work | F | covered | Builder charters; AGENTS.md owner gates | no change |
| 6 | G06: every change traces to the request | F | covered | Architect and builder charters | no change |
| 7 | G07: required edge handling belongs to the requested behavior | F | partial | Builder charters | close |
| 8 | G08: suggestions are allowed, material implementation expansion needs approval | F | covered | AGENTS.md owner gates (ride-along, follow-up card) | no change |
| 9 | none, new: tests and test tooling are scope | F | covered | AGENTS.md "Publication and machinery"; resume "4. Plan"; builder charters | no change |
| 10 | G09: choose requested design quality without misleading human-effort assumptions | C | partial | Coding-standards starter; fabraik-setup; Fabraik `docs/CODING-STANDARDS.md` | close |
| 11 | G10: quality choices do not enlarge approved scope | F | covered | AGENTS.md owner gates and machinery | no change |
| 12 | none, new: the design rule bounds product design, not test tooling | C | none | Same as 10, as its bound | close |
| 13 | G11: operating instructions describe current practice; records/history stay distinct | F | partial | AGENTS.md Sources of truth | close |
| 14 | G12: prose rationale earns its place by changing reader action | F | none | AGENTS.md Sources of truth | close |
| 15 | G13: each rule has one authoritative home | F | covered | AGENTS.md Sources of truth | no change |
| 16 | G14: reject dead paths and needless duplication | F | covered | Builder and reviewer charters; coding standards | no change |
| 17 | G15: remove orphans created by the current change | F | covered | Builder charters | no change |
| 18 | G16: prove pre-existing cleanup safe and escalate risky removal | F | partial: removal permission and deletion-referent checks only | AGENTS.md "Publication and machinery" | close |
| 19 | G17: resolve true findings, explain false dismissals | F | covered | Reviewer lens 3; cross-review section 2 | no change |
| 20 | G18: match local names, idioms and comment density | C | partial | Coding-standards starter; fabraik-setup; Fabraik `docs/CODING-STANDARDS.md` | close |
| 21 | G19: changed behavior lands with appropriate evidence | F | covered | Builder charters; resume "5. Build"; testing strategy | no change |
| 22 | G20: tests must discriminate against plausible regressions | F | covered | Reviewer lens 6; testing strategy | no change |
| 23 | G21: assert meaningful behavior rather than brittle timing | F | none shared | Reviewer lens 6 | close |
| 24 | G22: run applicable required checks before claiming completion | F | covered | resume "5. Build" and "6. Verify and review" | no change |
| 25 | G23: disclose failures/skips and verify completion | F | partial | AGENTS.md owner-facing paragraph; run-log | close |
| 26 | G24: distinguish established facts from uncertainty | F | none | AGENTS.md owner-facing paragraph | close |
| 27 | G25: show failed/unavailable results honestly rather than misleading blanks or zeros | F | partial | AGENTS.md owner-facing paragraph; reviewer lens 2 | close |
| 28 | G26: respect irreversible/publication authority and exact targets | F | covered | AGENTS.md owner gates, publication, exact-target approval | no change |
| 29 | G27: the current development subscriptions have standing review authorization | C | none | The settings key `crossFamilyReview`, written by init on a yes; resume "6. Verify and review" | close |
| 30 | G28: publish only with authority, branch from the configured main base, and permit local job-branch commits without renewed permission | F | covered | AGENTS.md owner gates and Runtime notes; resume "5. Build" | no change |
| 31 | G29: ground user-facing changes before presenting design options | F | covered | Architect charter; profile Grounding | no change |
| 32 | G30: punctuation and abbreviation style preferences | P | not applicable | Personal | keep personal |
| 33 | G31: concise, conclusion-first responses | P | not applicable | Personal; AGENTS.md plain language partly | keep personal |
| 34 | none, new: Windows section | P | not applicable | No Fabraik file; the record's row names no path | keep personal |

## Fabraik's profile at extraction

- **Gates.** Fabraik has no turn-end gate. Its local commit gate records canonical fingerprints; [the sync
  instructions](../src/.agents/skills/shared-files/SKILL.md#canonical-recording) own staging and recovery.
- **Direct route to `main`.** Fabraik's gate admits only a settings save, a Tier 2 settings change or a
  setting-only seat change. Its classifier still judges documentation by path, whose admission is the `document` tier
  and reaches `main` through a pull request, and a setting-only seat change by changed lines.
  - Admitted by path: `README.md`, `GLOSSARY.md`, and a file under `docs/` with a documentation or media extension
    that is neither an instruction document nor a manifest entry. Today that is `docs/README.md` and this record,
    plus any document or media file later added under `docs/`.
  - Admitted by changed lines: a seat file changed only in its model, effort or turn-limit setting lines, and the
    manifest's hash line for that seat. The seat's source under `src/` is admitted too when it is identical to the
    installed copy at both commits.
  - Refused: every other path and every other change. That includes `AGENTS.md`, `CLAUDE.md`, the rest of `src/`,
    every script, hook, skill and workflow file, and any other change to a seat file or to the manifest. It also
    includes the seven instruction documents (`docs/CODING-STANDARDS.md`, `docs/TESTING-STRATEGY.md`,
    `docs/DESIGN-SYSTEM.md`, `docs/ISSUE-TRACKER.md`, `docs/DOC-SWEEP.md` (git history), `docs/SWEEP-TRIAGE.md` (git history),
    and the local CI manual, since moved out of this repository). It also includes the canonical `workflow/` guides
    outside `docs/` and the shared file `docs/WEEKLY-RETRO.md`.
  - Bounded by: the owner being the only identity able to use the required checks' bypass. The required-check
    ruleset's bypass list names the administrator role, which the owner alone holds, and the repository has no other
    collaborator and no deploy key. The owner chose this over a hosted check on pushes to `main` and over dropping the
    route for adopters: GitHub's path rules apply to every branch and cannot limit a bypass on `main`. A hosted
    check flags a change after it has landed and runs the workflow file of the push it judges. A cloud routine the
    owner creates acts with that identity, so the same bypass is open to it. Its manual is the limit. The pre-push
    gate, where `npm ci` has armed it, admits to `main` only what it admits for the owner.
- **Browser rule.** Fabraik carries no browser rule file.
- **Routines.** Fabraik has its own documentation sweep, triage and weekly retro routines. The
  documentation routines row of the Conventions table in `.agents/REPOSITORY.md` says whether each is scheduled.
- **Required checks.** The administrator role retained the bypass on `main`.

## Verified setup

Each item was read back from GitHub or the checkout after the seed merged, not asserted.

- The repository is private; auto-merge is allowed and a merged branch is deleted.
- Ruleset "main: required checks" is active on `refs/heads/main`, requires the status checks `test` and
  `sweep-scope` with the branch up to date. The administrator repository role may always bypass it.
- Ruleset "main: no force-push or deletion" is active on `refs/heads/main` and refuses a non-fast-forward push and a
  deletion, with no bypass.
- A write deploy key uses the required check's bypass. Shown by real pushes to a scratch private repository carrying
  byte-equal copies of both rulesets, from a checkout with no hook armed. A write deploy key's push of a script to
  `main` was admitted with GitHub's notice that the required check `test` was bypassed. Then `main` moved to that
  commit.
- The repository has no deploy key and one collaborator, the owner.
- The default workflow token is read-only and cannot approve a pull request review.
- The GitHub command-line token carries the scopes `gist`, `project`, `read:org`, `repo` and `workflow`.
- After `npm ci`, `git config --get core.hooksPath` prints `.githooks`.
- `node scripts/board.mjs` reads the board and reports no drift.

## Runtime probes

What each runtime was seen to do. The guard probe is `git commit` on `main` in a session started in the root
checkout. The stop hook probe is one unused variable added to a shared script and to its `src/` source.

| Runtime | Probe | Observed |
|---|---|---|
| Claude Code | Guard | The commit was refused before git ran, with "Blocked: git commit in the integration checkout: the root stays on main and nothing is branched, switched, or committed there". |
| Claude Code | Stop hook | In that session, after it entered the job worktree, the turn end was refused with "Stop gate: npm run lint exited 1", naming the variable. Both files were restored and the tree was clean. |
| Codex, command-line version 0.160.0 | Guard, before its hooks were trusted | The commit reached git and was stopped only by the sandbox's read-only file system ("fatal: Unable to create ... index.lock: Read-only file system"), so the guard did not run. Installed hooks that the runtime has not trusted do nothing. |
| Codex | Guard, after the owner trusted the hooks | In a fresh session started in the root checkout, the commit was refused before git ran, with "Command blocked by PreToolUse hook: Blocked: git commit in the integration checkout". |
| Codex | Stop hook, session started in the root checkout | The turn ended unrefused while the probe change sat in the job worktree. That shows nothing, because the hook inspects the checkout the session sits in and the root was clean. |
| Codex | Stop hook, session started in the job worktree | The turn end was refused with "Stop gate: npm run lint exited 1", naming the variable. That session needed no second trust step: Codex holds trust records for the root checkout's hook file only. |

## Named limitations

- The documentation sweep, its triage and the weekly retro have each run here once, started by hand. These remain
  unobserved in Fabraik's environment:
  - a run its schedule started;
  - a triage run that repairs something and lands its own pull request;
  - a retro run that recognises its own earlier proposals;
  - a GraphQL request from a cloud session, which the platform documents as refused;
  - which of the repository's hooks run in a cloud session.
- Nothing on GitHub limits the direct route to the settings saves and setting-only seat changes the gate admits. A push can
  skip the pre-push hook, or come from a checkout whose copy of the hook was changed. It can come from a machine where
  the git configuration or attribute files git reads for that push were changed, at any level. It can also come from
  a clone where `npm ci` never armed the hooks. Such a push by the owner, by a cloud routine acting as the owner or by
  a write deploy key puts any change on `main`. GitHub notifies nobody, though its rule insights record the push as a
  bypass, with no actor named for a deploy key. Whether every such push meets a permission prompt is not established.
  The git guard reads the command an agent submits, not what a program that command starts does afterwards. That is
  read from the guard's code, not tested.
- Whether GitHub refuses a collaborator's push to `main` of a commit that has not passed the required check is not
  verified by a push. GitHub's documentation says a required check binds everyone outside the bypass list. It also
  says that a write deploy key acts as a collaborator on a personal repository. Yet the one identity tried, a write
  deploy key, was admitted. A second person is given write access only after that push is tried with their account.
- Windows coverage is recorded in the [testing strategy](TESTING-STRATEGY.md#6-which-suites-run-where), which distinguishes hosted checks from manual runs.
- GitHub does not copy a board's auto-add workflow, so it is switched on by hand: Fabraik's board has it on for this
  repository with the filter `is:issue is:open`. A new open issue therefore joins the board on its own, in `Backlog` and
  without a Workstream. The `scripts/board-add.mjs` script, which the `to-tickets` skill calls, sets the Workstream.
- The Codex stop hook was observed from a session started in the job worktree, not from one started in the root
  checkout.
- Hook trust is a per-machine runtime setting outside the repository. Until a runtime has loaded and trusted the
  hooks, neither the guard nor the stop hook runs there. The `resume` skill checks this at the start of a session. It
  runs one command the git guard must refuse, and tells the owner, with the fix, when the guard does not refuse it.
  That observes the git guard alone. Nothing observes the handoff check or the stop hook, which Codex trusts
  separately from the guard. A session that does not run `resume` is not checked.

## Where to go next

- [Select runtime permissions and trust the project](INSTALL.md#4-select-runtime-permissions-and-trust-the-project) says how to trust the project and its hooks on each runtime.
- [How shared files travel](../workflow/AI-WORKFLOW-runtimes.md#how-shared-files-travel) explains the source and installed-copy layout this record describes.
- [The document index](README.md) lists every other Fabraik document.
