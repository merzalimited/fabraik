---
description: Install Fabraik into a new GitHub repository, then ship its setup card, which confirms the safety floor, and pick your first product card. You finish with a working install and one merged card.
---

# Ship your first Fabraik card

Install Fabraik into a new GitHub repository, then ship its setup card, which confirms the safety floor your first
product change needs, and pick your first product card. You finish with a working install and one merged card.

In this tutorial you:

- Get your tools and a fixed Fabraik release ready.
- Install Fabraik into a new repository with `init`, and check the result.
- Finish the install steps and merge the install.
- Start an agent session in the repository.
- File, build and merge the setup card, then check the install again.
- Pick your first product card once the setup report confirms the floor is on `main`.

Before you begin, you need:

- Node.js 26.15.1 or later, Git, and the GitHub command-line tool, `gh`. On Windows, use Git for Windows and native
  PowerShell.
- A Git author name and email. Without them, Git refuses your first commit with `Author identity unknown`. To set
  them, run these commands with your own name in place of `{{NAME}}` and your email in place of `{{EMAIL}}`:

  ```sh title="Terminal"
  git config --global user.name "{{NAME}}"
  git config --global user.email "{{EMAIL}}"
  ```

  Neither command prints anything when it succeeds.

- A published, immutable Fabraik release tag from your distributor or, when available, the public releases.
- Claude Code, Codex or both, installed and signed in.
- A personal GitHub account, where init creates your board. For an organisation, make the board yourself before you
  start; [the init questions](INSTALL-INIT-REFERENCE.md#the-questions) say why.

The commands use the placeholder `{{TAG}}` for the release tag. Replace it with the tag your distributor gave you. The
command output this page shows comes from the Fabraik source. The page describes GitHub pages and agent replies but
does not show them.

Follow this tutorial from the checkout for your selected tag. Phase 1 gives you the checkout.
For a release the public site's [Releases menu](HTML-RENDERING.md#release-addresses) lists, you can also read its versioned site. Otherwise use the checkout.

## Phase 1: Get your tools ready

1. Check your tools in a terminal opened in a folder you can write to. This folder holds both the Fabraik release and
   your project.

   ```sh title="Terminal"
   node --version
   git --version
   gh --version
   gh auth status --hostname github.com
   ```

   Each tool prints its version, and Node.js must report 26.15.1 or later. The last command reports whether you are
   signed in to `github.com`. If you are not, run `gh auth login --hostname github.com` and complete its prompts.

2. Give `gh` the `project` scope, which init needs to create your board. The status command of step 1 prints a
   `Token scopes:` line. Where that line already lists `'project'`, skip this step. Otherwise run the refresh.

   ```sh title="Terminal"
   gh auth refresh --hostname github.com --scopes project
   ```

   The command starts a sign-in in your browser. It prints a one-time code and copies it to your clipboard. It
   finishes once you enter that code in the browser and approve the access.

3. Clone the Fabraik release. If your tag is available as a public release, use the following command.
   For a private-only tag, follow the [signed-in clone instructions](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution).
   Replace `{{TAG}}` in every command.

   ```sh title="Terminal"
   git clone --branch "{{TAG}}" --single-branch "https://github.com/merzalimited/fabraik.git" "fabraik-{{TAG}}"
   ```

   The clone creates `fabraik-{{TAG}}`. Keep that folder unchanged because init runs from it.
   If the selected release is unavailable, stop and ask your distributor.

4. Confirm the checkout is the tagged release.

   ```sh title="Terminal"
   git -C "fabraik-{{TAG}}" describe --tags --exact-match
   ```

   It prints your release tag, `{{TAG}}`. If it prints anything else or fails, stop and ask your distributor.
   For a public release, read the [licence, notices and fixed release notes](INSTALL-WORKFLOW.md#2-obtain-the-fixed-distribution)
   in that checkout and check that tag's publication on GitHub.

## Phase 2: Install into a new repository

### Create the repository and its branch

1. Create a private repository with a README, so it has a first commit. Replace `{{OWNER}}` with the account that
   owns the repository and `{{PROJECT}}` with its name, here and in every later command.

   ```sh title="Terminal"
   gh repo create "{{OWNER}}/{{PROJECT}}" --private --add-readme
   ```

   The command prints the new repository's address. Its default branch is `main`, unless you changed your account's
   default branch name. In that case, rename the branch to `main` on GitHub before you continue.

2. Clone the repository beside the release.

   ```sh title="Terminal"
   gh repo clone "{{OWNER}}/{{PROJECT}}" "my-project"
   ```

   You get a folder named `my-project` beside the release folder, holding your repository.

3. Change into the repository folder.

   ```sh title="Terminal"
   cd "my-project"
   ```

   Your terminal is then in `my-project`, where the rest of this tutorial runs.

4. Create the install branch from `main`.

   ```sh title="Terminal"
   git switch "main"
   git switch -c "install-fabraik"
   ```

   Git reports that it switched to the branch `install-fabraik`.

### Run init and check the result

1. Run init and answer its questions.

   ```sh title="Terminal"
   node "../fabraik-{{TAG}}/scripts/fabraik.mjs" init --target "."
   ```

   Init asks one question at a time. Give these answers:

   | Question | Your answer |
   |---|---|
   | Which do you have? Claude (Claude Code), Codex and Gemini (through Antigravity) | The ones you use from `claude`, `codex` and `gemini`, separated by commas. Enter takes the ones init found on your PATH where they include Claude or Codex |
   | Authorize cross-family review? Init asks it only with both Claude and Codex | Type `yes` (or press Enter) to let the other model family review your changes. Type `no` to keep reviews in the same family without prompts; you can still request the other family in any job's chat |
   | Use Herdr? | Type `no` unless you run this repository's work in Herdr (pressing Enter chooses `yes`). A yes adds a question for the coordinator's runtime, where Enter takes the default |
   | When should finished work wait for your yes? | Enter for `on-screen` |
   | Approve each plan before anything is built? | Enter for `no` |
   | GitHub login that owns the board | Your personal GitHub login |
   | Is it a personal account or an organisation? | `personal` |
   | The name of this repository on GitHub | The `{{PROJECT}}` part of `{{OWNER}}/{{PROJECT}}` |
   | Number of the existing GitHub Project, or `create` | `create`, then `yes` to confirm the board |
   | Turn on the docs website? | Type `no` to leave the website out of this first install (pressing Enter chooses `yes`) |
   | Turn on the Greptile external review add-on? | `no` |
   | Install the default documentation gate? | `yes` (or `no` if you do not want direct pushes to `main`). Warning: the direct route uses a local git hook and needs GitHub branch-ruleset bypass permission for your account |
   | Does the project have a user interface? | Your real answer; `yes` adds a question about a web interface |
   | Coding standards, testing strategy and design system | `starter` for each |
   | Which packs apply? | Enter takes the packs init found from your files, or type `none`. A pack adds a short rules page read only for that kind of work |

   Init then prints the settings it will record and asks `Write these settings and install the workflow? (yes/no)`. Answer
   `yes`; init creates the board only after that.

   Init prints `created GitHub Project` with the board's number and your login. It ends with `installed:`, the count
   of files it wrote, and eight numbered steps. Phase 3 follows the first seven, and Phase 5 covers the eighth. If init
   refuses or stops part way, follow [Exit codes](INSTALL-INIT-REFERENCE.md#exit-codes).

2. Check the install.

   ```sh title="Terminal"
   node "../fabraik-{{TAG}}/scripts/fabraik.mjs" check --target "."
   ```

   Because init records your release in `.agents/factory-manifest.json`, check needs no `--from`. Only an install from
   a copy at no release tag, or an older install, has no record and needs `--from "{{TAG}}"`.

   Check writes nothing. It reports four categories in order: `blanks`, `drift`, `lag` and `manual`.

3. Read the `blanks` lines at the start of the report. Each starter page init wrote is still blank, so each one is a
   finding:

   ```text title="Output"
   blanks: "AGENTS.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   blanks: ".agents/REPOSITORY.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   blanks: "GLOSSARY.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   blanks: "docs/ISSUE-TRACKER.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   blanks: "docs/CODING-STANDARDS.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   blanks: "docs/TESTING-STRATEGY.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   blanks: "docs/ARCHITECTURE.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   blanks: "docs/TOURS.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   blanks: "docs/DIAGRAMS.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   blanks: "docs/THREAT-MODEL.md" is still a blank starter; complete its repository-specific instructions and remove the starter marker
   ```

   Init's eighth step names these same pages. With a user interface, another line names `docs/DESIGN-SYSTEM.md`.
   Expect these findings at this point: the setup card in Phase 5 clears the safety floor, and the follow-up cards it
   files clear the rest. Because of them, check exits 1 when it observes every category. A line that says `unavailable` is a different result, which [Read the
   report](INSTALL-CHECK.md#read-the-report) explains.

## Phase 3: Finish the install

Init's numbered steps finish the install, in the order it printed them.
[After it runs](INSTALL-WORKFLOW.md#after-it-runs) gives the detail for each step.

### Open the install pull request

1. Install the dependencies.

   ```sh title="Terminal"
   npm install
   ```

   npm writes `package-lock.json`, which the `tests` workflow needs. npm may end with an audit notice that counts
   vulnerabilities in development dependencies. Expect that notice: the install needs no action. Do not run the
   `--force` fix it suggests, because that changes the dependency versions the workflow was tested with.

2. Commit the install with the lockfile, leaving the workflow out.

   ```sh title="Terminal"
   git add -A ':(exclude).github/workflows/tests.yml'
   git commit -m "Install Fabraik"
   ```

   Git records one commit with the message `Install Fabraik` on the `install-fabraik` branch. Before it does, the
   installed pre-commit hook may print documentation-lint warnings, each starting with `⚠`. They concern date stamps in a
   bundled skill you did not write. Expect them too: they are warnings, and the commit still goes through.

3. Push the branch.

   ```sh title="Terminal"
   git push -u origin "install-fabraik"
   ```

   Before the push goes through, the installed pre-push hook runs lint and the `scripts/lib` tests.

4. Push the workflow in a commit of its own.

   ```sh title="Terminal"
   git add .github/workflows/tests.yml
   git commit -m "Add the tests workflow"
   git push
   ```

   GitHub can miss a new repository's first workflow in a push this large, but it sees one pushed on its own. The
   branch then holds the install and the workflow as two commits.

5. Open a draft pull request.

   ```sh title="Terminal"
   gh pr create --draft --title "Install Fabraik" --body "Install the Fabraik workflow."
   ```

   The draft pull request then appears on GitHub.

6. Mark the pull request ready.

   ```sh title="Terminal"
   gh pr ready
   ```

   The `tests` workflow then reports a check named `test`. Wait until it passes on the pull request.

#### If `test` fails or is cancelled

Do not merge while `test` fails. Run `gh pr checks` and copy the run number after `/runs/` on the `test` line as
`{{RUN}}`.

- If `quality` failed, read the failure log, fix the cause and push again to start a new run.
- If `quality` was cancelled, rerun the workflow and wait for `test` to pass.

```sh title="Terminal"
gh run view {{RUN}} --log-failed
gh run rerun {{RUN}}
```

The first command prints the log lines of the run's failed steps, and the second starts the whole run again.

When the rerun finishes and `test` passes, continue with the branch rulesets in [Protect main and merge](#protect-main-and-merge).

### Protect main and merge

1. Point `gh` at your repository from the repository folder.

   ```sh title="Terminal"
   gh repo set-default "{{OWNER}}/{{PROJECT}}"
   ```

   The command prints `✓ Set {{OWNER}}/{{PROJECT}} as the default repository for the current directory`.

2. Create the two branch rulesets on `main`. Run the two commands under
   [Branch rulesets](../src/.agents/skills/shared-files/SKILL.md#branch-rulesets) in the `shared-files` skill, and confirm
   both as that section says. Each command prints the ruleset GitHub created.

   Use the commands, which give the intended rulesets. GitHub's ruleset screens ask you to confirm access with a
   passkey or password. Their defaults also leave out "Require branches to be up to date before merging", which the
   first command sets. A ruleset made on the screens therefore differs unless you tick that box.

3. Turn on auto-merge for the repository.

   ```sh title="Terminal"
   gh repo edit "{{OWNER}}/{{PROJECT}}" --enable-auto-merge
   ```

   The command prints `✓ Edited repository {{OWNER}}/{{PROJECT}}`. To check, open the repository's Settings, then
   General, and confirm that "Allow auto-merge" is ticked. [After it runs](INSTALL-WORKFLOW.md#after-it-runs) says
   why delivery needs this setting.

4. Have each runtime you chose trust the hooks. Start it from the repository root and follow
   [Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md). That page says what each permission in Claude
   Code's trust prompt is for, so you can check the prompt against it. In each runtime, `/hooks` then lists the active
   hooks.

5. Create the two kind labels a new repository lacks. The board needs five kind labels: `epic`, `enhancement`,
   `task`, `bug` and `documentation`. GitHub's default labels already supply `bug`, `documentation` and
   `enhancement`, so you create `epic` and `task`.

   ```sh title="Terminal"
   gh label create epic --repo "{{OWNER}}/{{PROJECT}}"
   gh label create task --repo "{{OWNER}}/{{PROJECT}}"
   ```

   Each command adds one label, and the repository then holds all five.

6. Once `test` passes, merge the install pull request on GitHub. The install lands on `main`.

## Phase 4: Start a session

1. Update your clone's `main` with the merged install.

   ```sh title="Terminal"
   git switch "main"
   git pull --ff-only
   ```

   Git moves `main` forward to the merge. The repository root stays on `main` from here, and each job works in its
   own worktree.

2. Start a session from the repository root, with the permissions this tutorial uses. Do the one substep for your
   runtime.

   - With Claude Code, run:

      ```sh title="Terminal"
      claude --permission-mode auto
      ```

   - With Codex, run:

      ```sh title="Terminal"
      codex --sandbox workspace-write --ask-for-approval on-request
      ```

   The session opens at the repository root.

3. Confirm the session's settings. In Claude Code, the mode indicator says auto. In Codex, `/status` shows
   `workspace-write` and `on-request`. If a setting differs, stop and follow
   [Set runtime permissions and trust](INSTALL-RUNTIME-TRUST.md).

## Phase 5: Ship the setup card

The setup card confirms your repository's safety floor: the test command, product hard constraints, the three safety
rows in `AGENTS.md` (`sign-off`, `security review` and `hard to undo`), one evidence rule and a check (called an
observer: its entry point, expected result and command) for your first product change.

Other starter pages wait for follow-up cards so nothing else delays your first product card. In Codex, start each skill
name with `$` instead of `/`, such as `$to-tickets`.

Start the card in a fresh session.

### File and pick the setup card

1. Type `/to-tickets`, followed by what the card is for: confirming the safety floor and verifying it with `check`.
   The session proposes one card with its title, blockers, required capabilities and outcome, and creates nothing until
   you approve. Your tracker page's Workstream convention (how cards are grouped by area) is still a starter line, so
   the session asks you to settle it.

2. Approve the proposal, or ask for changes first. The session files the issue, places it on the board in
   `Backlog` and verifies both.

3. Type `/resume` and pick the setup card's row. The session states its model, then shows a table of cards with one
   recommended row. Your pick starts the job in its own worktree, with no second confirmation.

### Confirm the floor and merge

1. Answer the session's setup questions. Once the job starts, the session normally begins setup by itself and asks
   them. If it has not started setup, type `/fabraik-setup`. If it asks where the Fabraik release is, give it your
   `fabraik-{{TAG}}` folder. The session lists the pages that stay blank, asks you to name your first product change
   and shows the floor as one proposal.

2. Confirm the floor, or ask for changes. The proposal includes all three safety rows together (`sign-off`,
   `security review` and `hard to undo`), and you confirm everything once. If you ask for edits, the updated proposal
   comes back for confirmation before a builder commits the floor.

   Next, the session proposes follow-up cards in `Backlog`, each blocked by the setup card: your first product card,
   one card per remaining blank starter page, and for a screen, one verification-skill card. It also offers that blocker
   for existing product cards, then runs `check` on the job worktree before delivery.

3. Answer yes to the decision card. The review may first ask you to confirm corrected wordings again, once or more.
   After its review, the session shows the card: what changes, the checks, the risk and one question. That yes covers
   the push through the merge, and closeout runs automatically after the merge.

4. Warning: GitHub unblocks dependent cards whenever a blocker closes as completed, even if its pull request never
   merged.

   Read the setup report before you pick anything. At closeout, the session fetches `main` and checks `AGENTS.md` for
   leftover placeholder `Starter:` text in "Hard constraints", `security review` and `hard to undo`. If the setup card
   closed without merging, leave the blocked product cards unpicked.

5. Check the merged install from a second terminal in `my-project`.

   ```sh title="Terminal"
   git pull --ff-only
   node "../fabraik-{{TAG}}/scripts/fabraik.mjs" check --target "."
   ```

   The report lists the deferred starter pages under `blanks`, and check exits 1 when every category is available or
   4 when one is unavailable. Check exits 0 only when all four categories are healthy;
   [Read the report](INSTALL-CHECK.md#read-the-report) explains each line.

### Pick your first product card

Once the setup report confirms the floor is on `main`, name your first product card for `Ready` or type `/resume` and
name that card. It carries the observer you confirmed: its entry point, the result you expect to see and the command that
shows it. The follow-up cards for the deferred pages come after.

Once those pages are complete, `blanks: healthy; no action needed` covers only the checked starter documents. For a
screen, the board tracks the verification card that completes the feature pages.

## Result

You have a GitHub repository with Fabraik installed, the safety floor confirmed on `main` and one merged card, and your first product card chosen for work.
Later cards follow the same path: file a card with `/to-tickets`, pick it with `/resume` and answer its decision card.

Go on to these pages:

- [Check an install](INSTALL-CHECK.md) explains each category of the report and each exit code.
- [Update to a named release](INSTALL-UPDATE.md) moves your install to a later release.
- [Init command reference](INSTALL-INIT-REFERENCE.md) lists every question, file and exit code of `init`.
- [Settings file reference](INSTALL-SETTINGS-REFERENCE.md) lists every settings key (including `crossFamilyReview` and `"securityProfile": "personal-tool"` for single-owner tools) with its default and purpose.
- [The queue panel](QUEUE-PANEL.md) and [Add a Home Chief advisor](INSTALL-HOME-CHIEF.md) cover running multiple projects from a Herdr Home.
- [Install the workflow](INSTALL-WORKFLOW.md) covers preparing your tools, board and worker machines.
- [The software factory](../workflow/AI-WORKFLOW.md) explains how a job runs from pick to closeout.
