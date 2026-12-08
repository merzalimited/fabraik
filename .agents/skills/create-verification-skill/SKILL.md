---
name: create-verification-skill
description: "Generate a repository-local verification skill and feature map that drive the app the way a user does, in any language, framework or platform. Use when a repository has a screen or other surface and no scripted way to prove its behavior, when setup asks for one, or when the profile's visual verification row names no verification skill for a screen."
---

# Create a verification skill

Adapted from the `create-verification-skill` skill of pstack by Lauren Tan, [cursor/plugins at c49b37a](https://github.com/cursor/plugins/tree/c49b37a2c0e7bede60a71ad7322e3f12c337a3da/pstack/skills/create-verification-skill), under the MIT licence whose text is in the `LICENSE` file in this skill's folder.

Every serious project needs a scripted way to drive the real app and prove behavior: launch it, exercise a feature the way a user would, and capture evidence. This skill generates that as a repository-local skill (`.agents/skills/verify-<app>/`) tailored to the repo. You write the generator's output for the next agent, not for a human: it will be read cold, mid-task, by an agent that has never seen the app.

## 1. Interview the repo, not the user

Start from the `visual verification` row of `.agents/REPOSITORY.md`. This skill covers one surface; the row may cover several. Answer these from the codebase and only ask the user what you cannot observe:

- **Surface:** what does a user actually touch? A web UI, a CLI/TUI, a desktop app, an API, a mobile app, a library? A repo can have several; pick the primary one and note the rest. Add a pointer to the generated skill in the row for that surface, and keep the row's instructions for the other surfaces.
- **Run:** how does the app start locally? Prefer the repo's own documented dev command (package scripts, Makefile, README quickstart). Note ports, env vars, seed data, auth.
- **Drive:** how can an agent interact with it programmatically? Existing harnesses first: Playwright/Cypress specs, expect scripts, PTY helpers, curl-able endpoints, a debug port. Only then pick a generic recipe: browser/CDP for web and Electron, a tmux/PTY harness for CLI/TUI, plain HTTP for services.
- **Observe:** what evidence can be captured? Screenshots, terminal transcripts, response bodies, logs, exit codes, DB state.
- **Isolate:** can two instances run side by side (ports, data dirs, profiles)? If not, say so in the generated skill: refusing to double-drive a shared instance beats corrupting the user's session.

If the checkout doesn't build or start as-is, fix that first (or report it precisely) before generating; a skill written against a broken base teaches wrong steps. When an irrelevant missing asset blocks startup (a static dir the API never serves, a sample config), the generated skill may create it, clearly marked as verification scaffolding, and remove it in cleanup.

## 2. Generate the skill

Write `.agents/skills/verify-<app>/SKILL.md`. Make a byte-identical `.claude/skills/verify-<app>/` wherever Claude Code is an effective runtime: the settings file's `runtimes` names `claude`, or the key is absent, which means both runtimes. The generated files belong to the repository and never enter the shared-file manifest.

Give it YAML frontmatter (`name: verify-<app>` and a `description` that names the app, the surface, and when to reach for it; without frontmatter the skill never registers) and these sections, each grounded in what the interview actually found (no placeholders left):

- **Launch:** the exact command that starts the app for verification, and how to tell it's ready (a log line, a prompt). Launch must reach a usable state from an empty data dir, including any migrations and seed data. Ready means usable, not just that a process answers. A database health check can pass while its init scripts are still running. Include teardown. For a short-lived CLI or TUI there is no server to keep alive: launch means build the binary (or install deps) once, then start each drive in its own isolated PTY or tmux session.
- **Doctor:** one read-only check that answers "is this instance worth driving?": process up, right version/build, port owned by us, auth valid. An agent runs this first whenever anything looks off. It confirms the driving tool itself is present before any drive. For a browser harness it confirms the browser is installed, by launching it or finding its executable, not only that the harness package or a page answers; a missing browser fails the doctor, which prints the command that installs it. It also confirms that the instance answering is the one this run started.
- **Drive:** the harness recipe with real selectors/commands from this repo, not examples. Prefer stable handles (ARIA labels, data attributes, prompt strings, route paths) over coordinates and tab order.
- **Evidence:** what to capture for a proof and where it goes: under the job's ignored worklog, `.claude/worklog/<branch>-verify/<feature>/`. State the proof standards: exercise the real user path, not internal setters or test-only endpoints; capture the action and the resulting state, not just the final screen; verify side effects (files written, rows inserted, messages sent) alongside what's visible; mocks only where a production boundary already isolates the external system. When the safe path is a dry-run or test mode, verify what it actually skips by observing (files, network, git refs) rather than trusting its name: some dry-runs still touch the network or open a browser. Before an image leaves the worklog, inspect it for live titles that were never published, local paths and account details, and attach only a copy with those obscured.
- **Cleanup:** how to tear down instances the run created. Never kill by process name; kill what you started. Cleanup removes instances and scratch state, never the evidence: proof artifacts survive the teardown, in the worklog location the skill names.

The skill ships no script and no test helper. A probe a run needs is throwaway scaffolding under that run's worklog folder, made again for each run and never committed.

## 3. Seed the feature map

Create `.agents/skills/verify-<app>/features/README.md` plus one page for each of three to five important user-facing features, identified from routes, commands, menus, or docs. Follow [references/feature-map.md](references/feature-map.md): a README index and one page per feature. Each page answers, from the user's point of view: what the feature is, how to reach it, how to drive it with the harness, and what observable end state proves it works.

Each journey goes through the product's own controls from its entry point, never a direct internal open. Before it is driven, each page freezes one observation that a failed or empty read could not produce, and names what such a failed read looks like. If the seed data lacks a precondition that a journey needs, the journey reports a failure and the reason goes in that feature's `Gotchas`. Never weaken the journey to make it pass. The map is the repo's maintained verification source; a proof that drives one convenient entry point is incomplete when the map lists others.

## 4. Prove the generated skill before relying on it

Run its own instructions end to end: launch, doctor, drive every feature page, capture evidence, clean up. After cleanup, confirm the evidence still exists at the named location; a cleanup that eats the proof fails this step. Fix what fails, and run the generated cleanup after every failed iteration too, so broken attempts don't strand processes and ports. A page not yet driven is marked draft at its top, and no proof relies on it. A journey whose precondition the run cannot safely meet, such as a write to live data, is recorded unverified with its reason under `Gotchas`, never weakened. A generated skill that was never executed is a draft, not a deliverable. If you proved it in a stand-in for the real target (a container in place of a fresh VM, a local stack in place of a remote one), list every setup step the stand-in did that the target will not. Those steps stay unverified until a run on the real target covers them.

## 5. Keep the map honest

A change that affects a mapped feature updates its page in the same pull request, as the visual reference of the `resume` skill says.
