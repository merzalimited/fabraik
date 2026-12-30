# Fabraik coding standards

This document owns three questions: how first-party code is written when it is written, where a first-party skill's text
is placed, and what a new or widened refusal or owner prompt must justify. These standards apply prospectively,
to code and skill text being
written or next touched, and never authorise a repository-wide rename, decomposition, documentation, or comment
campaign. They supplement, and never reopen, the installed-copy, guard, test, review, and publication contracts.

- **Canonical names and idioms.** Use the domain glossary and existing local naming families; prefer a precise domain role
  over generic names such as Manager, Engine, Handler, Helper, or Utils.
- **Cohesion over size.** A function or module owns one coherent responsibility at its level. Extract only when it
  centralizes policy, creates a meaningful test seam, separates calculation from effects, or reduces what callers
  must know; size is a review signal, not an acceptance limit.
- **No dead code.** Keep the code free of dead paths, redundant guards, scaffolding, and needless duplication.
  Before a change adds a helper, a configuration block or a repeated assertion, it looks in the files it touches
  and their tests for one that already does the same work and reuses it; a second copy the change leaves in place
  carries a one-line comment giving its reason.
- **Explicit important boundaries.** An important boundary makes its accepted inputs, outputs, unavailable and no-op
  states, failures, and side effects explicit in the smallest reliable form; validate input an adversary in the plan's
  **Threat boundary** can reach, and test the observable contract. This mandates no docblock, wrapper, or
  documentation for every private helper. Whether a finding about a record shape the changed code never writes is
  beyond the card is the **Finding bar** in `resume`'s review reference.
- **Threat boundary and destructive automation.** Every plan declares its `Threat boundary` and adds no new
  destructive automation outside its own card, as the rules of those names in `resume`'s plan review reference,
  `.agents/skills/resume/references/plan-review.md`, say.
- **A restriction names its harm.** A restriction is one of two kinds. A refusal is a hook, a deny-list entry, a check
  or a "never" or "only when the owner says" sentence in a skill or charter. An owner prompt is a question the
  **Owner questions** rule in `resume`'s plan review reference covers, such as a confirmation, consent or disclosure
  prompt. A new or widened restriction of either kind names in one clause the specific harm it prevents, and stops or
  asks about only the narrowest thing that causes the harm, never a whole command family. A refusal is added or widened
  only where that harm is hard to undo, is one the owner gates keep for the owner, or has actually happened. An owner
  prompt is added or widened only as far as **Owner questions** allows, and needs none of those three conditions. Either
  kind in code has a test proving both that it stops or asks about that thing and that the nearest authorised action
  still works without it; either kind in a sentence is checked in review against one case it covers and the nearest case
  it leaves alone. Anything else is left open: the agent acts and reports.
- **Code explains what; comments preserve why.** Names, structure, test titles, and assertions carry ordinary
  behaviour; comments keep only the shortest load-bearing reason for a non-obvious invariant, unit, sentinel,
  intentional exception, side effect, external quirk, test-validity trap, or trade-off. Never preserve
  chronology, restate adjacent code, or impose comment quotas or arbitrary line limits. A change rereads every
  comment in the functions and test headers it edits and corrects or deletes any that its edit made untrue, so no
  comment claims more than the code beside it does.
- **Static checks cover every first-party runtime.** `eslint.config.mjs` owns the Node lint surface (scripts and
  modules in the hook directories), the browser JavaScript surface (`docs-site/src/`) and the Herdr panel
  surface (`.agents/herdr/fabraik-queue/main.js`, linted with only the globals Herdr gives a panel;
  `.agents/herdr/fabraik-queue/queue.mjs` falls under the Node surface); unused first-party
  variables are blocking unless they
  follow a documented intentional-discard convention. `npm run lint` also runs `scripts/static-checks.mjs`: ShellCheck over the shell scripts, actionlint over the GitHub workflow files and, on Windows only, PSScriptAnalyzer over the PowerShell scripts, each at the version and checksum that script pins. The static checks exit 75 only when they could not run and found nothing before (a failed download or an unsupported computer), and a finding exits 1 and blocks the turn; only exit 75 lets the end-of-turn check end the turn, with its reason, and push and the required check refuse both. A lint that is wrong for the code is allowed at its site with a one-line reason, never restructured around: a ShellCheck `disable` directive, an `ignore` entry in actionlint's configuration file, `actionlint.yaml` or `actionlint.yml` in `.github/`, or a PSScriptAnalyzer `SuppressMessageAttribute` with its `Justification`.
- **Windows path identity.** Compare two paths as the same file or folder only through a resolver that expands a Windows 8.3 short name such as `RUNNER~1` to the long form Git prints: `sameDirectory` in `scripts/lib/init.mjs` in repository-only scripts, and `longRealpath` in `scripts/lib/factory-sync.mjs` in shared files. Plain `realpathSync` keeps the short name. Native resolution fails with EISDIR on a RAM-drive volume without a volume mapping; `sameDirectory` answers that through its PowerShell bridge and `longRealpath` by returning the plain resolution, so such a volume keeps working. A plain `realpathSync` or `realpath` in production scripts fails the `no-restricted-syntax` rule in `scripts/lib/lint-config.mjs`, whose message gives the exemption comment; its reason names the call's use, and its class is one of: `trust`, a self-check, a containment under one plain-resolved root, or a comparison whose two sides share one producer, where resolving one side would rewrite a deliberate spelling; `uncompared`, a result only read, joined or written under; `not-windows`, a result that decides nothing on Windows; `herdr-folder`, a value compared with a folder Herdr reports, whose Windows spelling is unrecorded; `fallback`, the EISDIR fallback inside `longRealpath`. A comparison moved to a resolver lands with a Windows test titled `short name: ...` that names the folder by its 8.3 alias and still sees a foreign path refused.
- **Type checking covers first-party code.** First-party code is type checked wherever its language supports it. `tsconfig.json` owns the strict JavaScript check `npm run lint` runs over the scripts,
  hooks, Herdr panel and the site's build scripts, with `noImplicitAny` off so that a private helper needs no docblock
  to pass.
  `tsconfig.site.json` extends it over the site's browser code in `docs-site/src/`, whose packages only the site
  installs: `npm run lint:site` installs them in its own temporary copy and runs it there, and the first quality shard (`quality_shard_1`)
  runs its `tree:` form on every pull request marked ready unless `reach` reports `site=false`. No file opts out of the check: `npm run lint` refuses a `@ts-nocheck` directive. A type error is fixed with a
  correct type; where the checker is wrong for the code, the error is allowed at its site with `@ts-expect-error` and a
  one-line reason. An explicit `any` in a JSDoc type fails `npm run lint`, whose message gives the same-line exception.
- **TypeScript preserves type safety.** Enable `noImplicitAny` in first-party TypeScript source files, including tests.
  Ban explicit `any` there, including in type assertions, because it lets invalid operations pass type checking. Use a
  specific type when the shape is known. Treat untyped input as `unknown` and narrow it with runtime checks before use.
  Allow a local exception only when a TypeScript limitation or a required third-party type contract leaves no sound
  alternative. Keep it at the smallest site, explain why in a comment, and prevent `any` from spreading to callers.
- **Byte-significant line endings.** `.gitattributes`, the hook directories' own `.gitattributes` files and
  their invariant tests own the deterministic line-ending policy. First-party text remains LF. The pinned upstream
  `prism-react-renderer-2.4.1.LICENSE` retains its exact bytes only at
  `src/.agents/licenses/fabraik/prism-react-renderer-2.4.1.LICENSE` and
  `.agents/licenses/fabraik/prism-react-renderer-2.4.1.LICENSE`, with the adjacent scoped `-text` declarations.
- **Agent-facing commands are stable interfaces.** A command is deterministic and non-interactive, validates
  required values and rejects unknown or malformed arguments before external work, distinguishes success, no-op,
  valid zero, incomplete, and failure through authoritative exit status, and keeps default output bounded;
  mutations are restartable or idempotent where their semantics allow.
- **Design quality.** Choose the more robust, maintainable design for the work asked, never a weaker one because it
  is quicker to build; this governs product design, and Test economics bounds test tooling. Robust means the fewest
  failure modes for the outcome asked: delegating to a native non-force primitive, or cutting optional machinery under
  the **Repair stop** in `resume`'s repair stop reference, is never the weaker design. New destructive
  automation follows the rule of that name in `resume`'s plan review reference. A plan that touches Herdr, the
  Coordinator, the Queue, remote workers or another multi-machine feature first consults Herdr's live native manuals,
  listed under [Grounding](../.agents/REPOSITORY.md#grounding), and prefers a native Herdr primitive over custom code,
  orchestration or a workaround.
- **Test economics.** Where a test goes and its cost tier, in-process or wire proof, including when a test file is split
  by responsibility at birth or a new test goes to a focused sibling file, is the `tdd` skill's "Test placement and
  cost"; this bullet adds Fabraik's local rules. Reuse expensive fixtures through cloning where isolation and semantic
  equivalence are proven; construction-asserting and origin-sensitive tests keep fresh fixtures. Prefer injected
  execution seams for doubling external commands, and fakes avoid paying a full runtime boot per call. Judging whether a
  test file holds back its suite's critical path is an advisory budget and never a wall-clock gate. The installed suite
  keeps at least a quarter of each continuous integration lane's job time limit as headroom, an advisory budget measured
  on that lane's runner; a run that cancels a lane at its limit is a runtime finding, met by splitting or trimming the
  slowest tests, and a re-run alone does not settle it. New harness tests and machinery declare their recurring cost;
  which tool a change uses is "Publication and machinery" in `AGENTS.md`.
- **Skill text placement.** A rule every session using a first-party skill needs stays in the skill's main file.
  A rule only some sessions reach, such as a run mode, a cloud build or a setting a repository turns on, goes into
  the file that already holds that branch or, for a new branch, a new file in the skill's `references/` folder,
  behind a pointer in the main file that fires where the branch is reached. The read, message or setting that tells
  the branch apart stays in the main file beside the pointer, with no summary of the reference. A change to a branch
  whose rules are still in the main file stays with them. A change that would take a main skill file over its byte
  limit makes room in the same job: it moves a branch out word for word behind a pointer, or tightens sentences
  without changing what they require. A reference file over its limit is split by the case that reaches it.
