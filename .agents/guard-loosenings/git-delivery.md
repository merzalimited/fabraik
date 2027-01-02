# Guard loosenings: `block-unsafe-git` and delivery lanes

The exact boundaries of the approved guard loosenings in this subsystem, indexed in
[the ledger](../GUARD-LOOSENINGS.md). Each boundary is the owner's approval as written and grants only what it states.

## L2

PR / Card: Predates public history (60def4f)

The administrator role, which the owner alone holds, may bypass the required checks on `main` for the direct
route and the settings save; a push to `main` that skipped the local push hook is a finding whatever it carries, and so is a second holder of
that role or a write deploy key.

Guard test:

- None recorded

## L9

PR / Card: #873

The pre-approved `node scripts/merge-watch.mjs *` may, for a pull request watch, create one forwarding webhook on the watched repository through `gh webhook forward`, delete only the webhook ID it recorded while its own forwarder ran, and end only processes whose recorded identity (process ID, creation time and arguments) matches, where before it only read GitHub. The command runs the `gh-webhook` extension installed on the machine (installed with `gh extension install cli/gh-webhook`, at whatever version is installed) under the owner's GitHub login, so the extension is trusted like gh itself. The owner signed this off on card #873 at planning: the watch may create and delete one forwarding webhook on the watched repository, removed when it ends. A webhook the watch cannot prove its own is never deleted: the next watch stops and names it with the command that deletes it.

Guard test:

- `ANTI-REGRESSION: the merge watch writes nothing to GitHub but its own forwarding hook` in `scripts/lib/merge-watch.test.mjs`
- `ANTI-REGRESSION: the watch ends only processes whose recorded identity matches` in `scripts/lib/merge-watch.test.mjs`

## L13

PR / Card: #967, #929, #935, #1042

On card #967 the owner approved that a Herdr job, on either runtime, merges a card taken from `Ready` with
no owner question unless the card carries `show-me-first`, and that removing the marker is the only approval of a marked
card. On card #929 the owner approved the Codex Herdr job route under the existing same-account trust model, and on card
#935 that a coordinated job pushes `main` directly. The guard marks a Herdr job by the launch mark of L8
or by the Codex Herdr binding it verifies, and for that job only:

- It holds only the marker, the head its review named and, at a merge, a deferred finding without approval from the owner or [Chief under L81](chief.md#l81), a disclosed `Failed:` or `Untested:` line without a covering approval, a deferring body lacking its `Failed:` or `Untested:` line, or an `Untested:` line still reading `run-before-merge`, as L57 bounds it, and, for a body deferring nothing, an invalid Review block or a testing-gaps approval that no longer matches the review under L67 and [Chief's exception in L80](chief.md#l80). It reads no other wait reason, `waitForOwner` level, review tier,
  note, receipt, menu answer, card comment or fix line: the session judges `check` and `screenshot` from
  `node scripts/board.mjs --waits <card> --herdr`, and GitHub's required checks gate the merge. Only its own card's
  labels count, so a marker the owner removed carries through every later repair, and a marker added again holds again.
- It admits a ready or merge only for a pull request whose head is HEAD, the merge carrying
  `--match-head-commit <full head>` and the pull request number, and only where the saved write-up and the published
  body each carry exactly one `Reviewed commit: <full commit ID>` line under `## Evidence` naming that head. A ready or
  merge where either line is missing, doubled or names another commit is refused.
- It admits a push to `main` only as the checked squash of the version the job showed, `git push origin HEAD:main` for
  a Claude Code job and `git push --no-follow-tags origin <squash>^{object}:refs/heads/main` for a Codex job: HEAD is one
  commit on fetched `main` with the tree of `ORIG_HEAD`, `core.hooksPath` is `.githooks` and `.githooks` is fetched
  `main`'s, so the pre-push hook on the remote's `main` judges the push, and the saved write-up carries the same single
  line naming the head it squashes. No other run session pushes `main`.
- It never clears the marker: the guard refuses a plainly written `gh` or `queue.mjs` call that removes the label from the
  card, renames or deletes it, or writes the label endpoints with a plain `PUT`, `PATCH` or `DELETE` method, reading
  through `-R` and `--repo`, and refuses it to a Codex job whose Herdr binding cannot be read as well, with
  `a Herdr job never clears the show-me-first marker: the owner removes it`. Removing another label, and recolouring
  or describing the marker, stay admitted.
- A job waiting in `Awaiting push` restarts while its card carries the marker, and the Codex delivery hook
  `.agents/herdr/fabraik-codex-delivery.mjs` and its start-up check are gone, so a Codex launch carries no hook setting
  and only the Bash guard is verified.

The guard judges plainly written calls from the account's one trust model: any process of the owner's account can edit
a label, so this stops a session clearing its own hold by accident or on text it merely read, not one that works
around the guard. The `Reviewed commit:` line is written by the job itself: it binds the merge to the head the job names
as reviewed. On card #1042 the owner approved that this is the head the review covered or the head a clean final rebase
carried that review to, as [the merge route](../../src/.agents/skills/resume/references/herdr-job.md#the-merge-route) defines it, with a
`Review carried from:` line beside it naming the head the review covered. Only the review folders show the review
covered that head, and only the job's own comparisons decide a carry: the guard reads neither that line nor those
comparisons. The pinned merge's allow entry is the one L69 names.

Guard test:

- `967 a Claude Code Herdr job merges only the pinned checked head` in `scripts/lib/unsafe-git.test.mjs`
- `967 a Herdr publication needs the head its review named` in `scripts/lib/unsafe-git.test.mjs`
- `967 a Herdr direct push to main needs the head its review named` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a Herdr job never clears the show-me-first marker in its plain forms` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a coordinated job pushes main only as the squash of the version it shows, and no other run session pushes main` in `scripts/lib/unsafe-git.test.mjs`
- `929 pins a Codex Herdr pull request merge to the checked head` in `scripts/lib/unsafe-git.test.mjs`
- `929 pins a Codex Herdr direct push to the checked squash` in `scripts/lib/unsafe-git.test.mjs`
- `967 a held Claude delivery ends at the armed head's passed checks` in `scripts/lib/merge-watch.test.mjs`
- `967 a Codex Herdr job whose binding cannot be read never clears the show-me-first marker` in `scripts/lib/workflow-contract.test.mjs`
- `967 a held Claude delivery arms only a pull request with no auto-merge request` in `scripts/lib/coordinator-delivery.test.mjs`
- `967 a held Claude delivery stops before the webhook when GitHub does not confirm the armed repository` in `scripts/lib/coordinator-delivery.test.mjs`
- `967 an Awaiting push card restarts only while it carries show-me-first` in `scripts/lib/coordinator-start.test.mjs`
- `967 sends Herdr delivery instructions only to Codex Herdr jobs` in `scripts/lib/coordinator-start.test.mjs`
- `967 holds real Codex child launch until the Bash guard is verified` in `scripts/lib/coordinator-runtime.test.mjs`
- `967 board --waits --herdr prints the Herdr verdict` in `scripts/lib/board-cli.test.mjs`
- `967 a merge report says when only its route decides` in `scripts/lib/owner-queue.test.mjs`

## L14

PR / Card: #998

On card #998 the owner approved that the Herdr delivery forms of `scripts/merge-watch.mjs` pass over a
top-level key of the job's own settings file that their copy does not know, where before they refused it. They still
refuse every other fault the settings check finds at the top level of the file, and the pull request's own required check judges the new key.

Guard test:

- `ANTI-REGRESSION: Herdr delivery holds and readies a pull request whose settings add a key its pinned copy does not know` in `scripts/lib/coordinator-delivery.test.mjs`
- `ANTI-REGRESSION: Herdr delivery refuses a malformed or forbidden settings file before any delivery step` in `scripts/lib/coordinator-delivery.test.mjs`

## L17

PR / Card: #1058

On card #1058, the owner approved that the coordinated delivery lane and the workflow pin check work on
Windows the same as on Linux for a Claude Code job. Windows has no user IDs, file modes or execute bit, so those checks
are skipped there; the lane, like the cap lock, keeps its folders inside the user profile, and the job proof finds
`claude.exe` by name under the job terminal. Codex and every other platform stay refused. A Windows job's resume reads its workflow
version from its `fabraik.workflow` label alone, as the resume of a shell Herdr restored on Linux does, because Herdr's
Windows wrapper hides the launch marks.

Guard test:

- `ANTI-REGRESSION: on Windows the delivery lane refuses a lane folder outside the user profile` in `scripts/lib/coordinator-delivery.test.mjs`
- `ANTI-REGRESSION: on Windows the delivery state folder is refused outside the user profile` in `scripts/lib/coordinator-delivery.test.mjs`
- `ANTI-REGRESSION: on Windows delivery refuses a process chain with no claude.exe under the job terminal` in `scripts/lib/coordinator-delivery.test.mjs`
- `ANTI-REGRESSION: on Windows the coordinated merge watch refuses a state folder outside the user profile` in `scripts/lib/merge-watch.test.mjs`
- `ANTI-REGRESSION: on Windows the workflow snapshot accepts a regular file for an executable entry and still refuses changed bytes or another kind` in `scripts/lib/workflow-pin.test.mjs`

## L20

PR / Card: #1108

Card #1108 allows the next coordinated delivery and a named update that replaces or removes an
installed delivery-lane contract to archive a receipt after verifying the exact merged or closed pull request,
the previous holder's exit and the watcher record's absence. Both check the receipt's identity and bytes again
before moving it to a private archive beside the active path. Live holders, unsafe records and uncertain state
still hold delivery and update. Delivery retains its exact unqueued draft recovery and queued wait. A lane-changing
update still refuses any open pull request, readiness record or watcher record.

Guard test:

- `1108 delivery archives only finished receipts without a running holder` in `scripts/lib/delivery-lane-contract.test.mjs`
- `1108 lane-changing update archives only finished receipts without a running holder` in `scripts/lib/fabraik-installation.test.mjs`

## L25

PR / Card: #1201

On card #1201 the owner approved that a pre-approved run session publishes in any ordinary shape, where
before the guard judged the session's claim, the `waitForOwner` level, every wait reason, the open pull request queue,
auto-merge state, required checks and the form of each command. The guard refuses a run session's push, `gh pr create`,
ready or merge only for work acting on another repository or checkout (`GH_REPO` set, `GH_HOST` set outside L83, `-R` or `--repo` on
a merge, `gh` acting on another repository, a `cd` or `-C` into another checkout, a HEAD that is not its own `job/<n>`
branch, `remote.origin.pushurl` or `remote.origin.push` set), for a push naming anything but `origin` and its own branch
(a `+` refspec, `--all`, `--mirror`, `--delete`, `-d` or `--prune`), and for a ready, merge or direct push while its
card carries `show-me-first` or its labels cannot be read. A draft, `gh pr create` in any form, ready, merge,
auto-merge, `--force-with-lease` to its own branch and a chain of these pass; taking a pull request back to draft is
always admitted.

Guard test:

- `a run or Herdr job publishes, readies and merges its own pull request in any ordinary shape, chained commands included` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a run or Herdr job acts only in its origin repository, a cd in the chain included` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)
- `ANTI-REGRESSION: a run or Herdr job pushes only its own branch to origin` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)
- `ANTI-REGRESSION: a run or Herdr job pushes its own branch with a lease, and refuses a plain force or a forced refspec` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)
- `ANTI-REGRESSION: a run or Herdr job marks ready and merges nothing while its card carries show-me-first` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)

## L26

PR / Card: #1201

On card #1201 the owner approved that a run job may ready or merge another pull request in its own
repository, whatever branch it comes from or goes into, where before it readied or merged only its own job's pull
request. The card's own `show-me-first` hold and every refusal of L25 still apply.

Guard test:

- `a run job may ready or merge another pull request in its own repository` in `scripts/lib/unsafe-git.test.mjs`

## L27

PR / Card: #1201

On card #1201 the owner approved that the git guard reads only plainly written commands, as guarantee 1
defines an accident-catcher. It does not read a command inside a substitution or behind a shell wrapper such as `time`;
a quoted, escaped, variable or substituted command word, option, key or path; a hooks-path override carried by the
environment; a backslash-newline or an escaped separator inside a command; a marker clear written through `env`, a
`gh api` field, a body file, `--input` or a GraphQL query; or a bundled short flag such as `git push -fq`. Each of
those spellings is a known limit, listed in the one comment at the head of `scripts/lib/unsafe-git.mjs`, and is no
finding. The plain form of every keep-list rule is still refused.

Guard test:

- `a hidden spelling is no longer parsed, and the plain form of the same rule is still refused` in `scripts/lib/unsafe-git.test.mjs`

## L37

PR / Card: #1285

On card #1285 the owner approved that a home job readies and merges its project's pull request from
the home. A home
session may run `gh pr ready --repo github.com/<owner/name> <pr>` and `gh pr ready --undo --repo
github.com/<owner/name> <pr>` only where a job worktree under the home's `worktrees/<project>/<job>` or
`projects/<project>/.claude/worktrees/<job>`, on a `job/<n>` branch, has `<owner/name>` as its origin, and `gh pr merge
--squash --delete-branch --match-head-commit <full commit> --repo github.com/<owner/name> <pr>` only where such a
worktree's HEAD is that commit. The `github.com/` host keeps the GitHub CLI on github.com whatever host it would default
to, so a bare `<owner/name>` stays refused. A job worktree here is a linked worktree of the clone at
`projects/<project>`. A pre-approved or Herdr session runs its publication checks in that worktree against the named
repository. `GH_REPO`, `GH_HOST` outside L83, a pull request address and `--admin` stay refused. Known limit: an agent that
deliberately fakes a worktree can pass, as with every accident-catcher.

Guard test:

- `ANTI-REGRESSION: a home merge pinned to a home job worktree's HEAD in its origin repository is admitted, for an organisation-owned repository` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a home merge is refused for an unknown commit, another origin, a missing pin and the same number in another repository` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a home ready or undo is admitted only where a home job worktree has the named repository as its origin` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: a pre-approved home merge still meets publishCheck in its home job worktree, and --admin is still refused` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: the real Claude hook admits a pinned home merge only for a linked job worktree of a home clone` in `scripts/lib/workflow-contract.test.mjs`
- `ANTI-REGRESSION: the real Codex hook admits a pinned home merge only for a linked job worktree of a home clone` in `scripts/lib/workflow-contract.test.mjs`

## L51

PR / Card: PR #211, #776

A push to `main` whose every change is a Tier 2 settings change, in Fabraik the settings file, a
setting-only change of Fabraik's own seats or both and, in an adopter, the settings file with exactly the seats its
settings render, may skip the pull request through the administrator bypass; Fabraik's push gate admits nothing else
to `main`, each push gate admits the settings file only when the tier rule in `scripts/lib/runtimes.mjs` marks every
changed key Tier 2, a job never delivers it, and an agent runs the save only after the owner's yes to that exact batch.
The Antigravity guard answers such a save with `force_ask`, which asks and never approves.
`defaultJobRuntime`, set, changed or cleared, is a Tier 2 key (card #776) that takes this route only as the sole change
of its commit and of its push: the settings file is the only changed path, and every other stored key and value is its
parent's, an absent parent file read as the settings reader reads it. In an adopter that commit carries no rendered seat
or manifest, whatever the render of its parent would change.

Guard test:

- `ANTI-REGRESSION` tests in `scripts/lib/lane-settings.test.mjs`, `scripts/lib/lane-fabraik.test.mjs`, `scripts/lib/settings-save.test.mjs` and `scripts/lib/workflow-contract.test.mjs` (titles not recorded)
- `ANTI-REGRESSION: lane: a change to only defaultJobRuntime is a direct settings save in both modes` in `scripts/lib/lane-settings.test.mjs`
- `ANTI-REGRESSION: lane: defaultJobRuntime beside any other change, or naming an uninstalled runtime, is refused whole in both modes` in `scripts/lib/lane-settings.test.mjs`
- `ANTI-REGRESSION: lane: a push holding a defaultJobRuntime change is refused unless every commit changes only that key, in both modes` in `scripts/lib/lane-settings.test.mjs`
- `ANTI-REGRESSION: settings main saves only defaultJobRuntime straight to main when it is set, changed and cleared` in `scripts/lib/settings-save.test.mjs`
- `ANTI-REGRESSION: settings main refuses defaultJobRuntime beside any other change and writes nothing` in `scripts/lib/settings-save.test.mjs`

## L69

PR / Card: Predates public history (60def4f)

`.claude/settings.json` lets `gh pr ready *`, `gh pr merge --auto --squash --delete-branch *` and
`gh pr merge --squash --delete-branch --match-head-commit *` run with no permission prompt. Only the keep-list refusals
of `scripts/lib/unsafe-git.mjs` bound them. In every session they refuse an `--admin` merge, even quoted or escaped, and a
ready or merge naming another repository by `-R`, `--repo`, `GH_REPO`, `GH_HOST` or a pull request URL, except the home
forms L37 admits. In a run session they also refuse the checkout and branch, the `show-me-first`
hold and, for a Herdr job, the pinned head. The unprompted worktree add refuses a quoted `-B` or `--force`. A spelling the guard does not read, as L27 says,
runs with no prompt.

Guard test:

- `ANTI-REGRESSION: an --admin merge is refused in every session` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)
- `ANTI-REGRESSION: a run or Herdr job marks ready and merges nothing while its card carries show-me-first` in `scripts/lib/unsafe-git.test.mjs` (pin the refusals that remain)

## L72

PR / Card: #33

On card #33, the owner approved coordinated delivery on macOS for a Claude Code job, with the lane under the account's
Application Support folder and the same ownership and access-control refusals as Linux. Codex stays refused on
macOS. Where Herdr names the Claude Code process after its version, the sole-Coordinator check accepts it only for
a fresh Claude Code start with no job records, and the pre-delivery check accepts it in its registered worktree,
each only when the first argument's base name is `claude` and Herdr's status app is `claude-code`. Every other
reader of the Coordinator identity keeps the exact process name `claude`.

Guard test:

- `the delivery lane refuses a lane folder that belongs to another account` in `scripts/lib/delivery-lane-contract.test.mjs`
- `the delivery lane refuses a reservation record that belongs to another account` in `scripts/lib/delivery-lane-contract.test.mjs`
- `ANTI-REGRESSION: on macOS a Codex delivery is refused` in `scripts/lib/coordinator-delivery.test.mjs`
- `ANTI-REGRESSION: on macOS a merge-watch state folder under /private/tmp is refused` in `scripts/lib/coordinator-delivery.test.mjs`
- `ANTI-REGRESSION: on macOS a state folder whose access control list lets another account change it is refused` in `scripts/lib/delivery-lane-contract.test.mjs`
- `on macOS a version-named Claude Code Coordinator starts a fresh job only as the sole Coordinator with Claude Code's status and first argument` in `scripts/lib/coordinator-start.test.mjs`
- `on macOS Herdr delivery admits a version-named Claude Code job only with Claude Code's status and first argument in its worktree` in `scripts/lib/coordinator-delivery.test.mjs`
- `ANTI-REGRESSION: on macOS a version-named Claude Code Coordinator cannot resume a retained job` in `scripts/lib/coordinator-start.test.mjs`
- `ANTI-REGRESSION: on macOS a version-named Claude Code Coordinator cannot remove a predecessor's note forwarder` in `scripts/lib/coordinator-forward.test.mjs`

## L77

PR / Card: #704

`git commit`, `git branch` and `git switch` pass in the root checkout of a repository Fabraik does not manage. A repository
is managed when it is the hook's own; when it holds `.agents/factory-settings.json` or `.agents/factory-manifest.json` on
disk, in the index or in `HEAD`; or when a project list of the hook's own names its folder, coordinated or not, by
whatever path. The hook's own lists are those of its main checkout and of the Home whose `projects/` folder holds that
checkout. The guard looks at nothing above the target repository, so an unlisted repository with no Fabraik file is
unmanaged in a Home's `projects/` folder too. The refusal stands, with its cause on stderr, where any of this cannot be
read without a fetch, where the hook's environment points Git at another repository, and where the hook finds no list of
its own. It also stands, with its cause, where the repository's own `.agents` is a link or a Windows junction, which the
guard does not follow. The same holds where the repository's configuration sets `core.worktree`, as a Git submodule's
does, and where its branch file is damaged. On Windows a listed path that is a loop of junctions, which leads to no
checkout, does not keep the refusal.
The rules for checkout, merge, cherry-pick, revert, rebase and am are the same in every root checkout. Every other git
guard refusal, and a home's Codex job's containment in its bound worktree, is unchanged.

The owner allowed every form of the three commands, those that rewrite history or discard changes included, such as
`commit --amend`, `branch -f`, `switch -C` and `switch --discard-changes`. The accepted risk is that an agent rewrites local
history or loses unsaved edits in an unmanaged repository.

The owner also accepted four outcomes:

- A hook with no Home frees nothing, because an enrolled clone carries no Fabraik file.
- A command with a variable assignment or `env` before `git` stays refused.
- An enrolled clone with no Fabraik file loses this protection where only a different Home lists it, wherever it stands.
- A different folder that opens a listed project's Git directory is not protected through the list, only by its own
  Fabraik files.

Known limits: a variable exported by an earlier command that points Git at another repository is not seen; a second clone
of a listed repository, at an unlisted path, is protected only by its Fabraik files. A hook environment whose
`GIT_COMMON_DIR` names another repository makes a root checkout read as a linked worktree, which the root rule never
covered.

Guard test:

- `ANTI-REGRESSION: 704 branch work stays refused in the root checkout of the hook's own repository` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused in the root checkout of every project a Home lists` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused in the root checkout of a repository carrying .agents/factory-settings.json` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused in the root checkout of a repository carrying .agents/factory-manifest.json` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused in a root checkout that cannot be shown to be unmanaged` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 checkout, merge, cherry-pick, revert, rebase and am stay refused in the root checkout of a repository Fabraik does not manage` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: 704 branch work behind env named by its path stays refused in the root checkout of a repository Fabraik does not manage` in `scripts/lib/unsafe-git.test.mjs`
- `ANTI-REGRESSION: 704 judging branch work in a repository starts no file monitor that repository names` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused in a root checkout whose branch file is damaged` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused in a root checkout whose own configuration names another repository's files` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused in a root checkout whose own configuration names another folder of the same repository` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused, with its cause, while the path of a listed project cannot be resolved` in `scripts/lib/checkout-context.test.mjs`
- `short name: 704 branch work stays refused in the root checkout of a project a Home lists by its 8.3 alias` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused in the root checkout of a project a Home lists in another letter case` in `scripts/lib/checkout-context.test.mjs`
- `ANTI-REGRESSION: 704 branch work stays refused in the root checkout of a project a Home lists by a link and its parent folder` in `scripts/lib/checkout-context.test.mjs`
- `704 commit, branch and switch pass in the root checkout of a repository Fabraik does not manage` in `scripts/lib/checkout-context.test.mjs`

## L83

PR / Card: #763

A coordinated Claude Code job bound to a card and repository may inherit `GH_HOST=github.com` only with the valid
worker login and Home commit marks that claiming requires. The exception to L25 and L37 covers a push to the job's
own branch on `origin` and the explicit Home `--repo github.com/<owner>/<name>` forms for draft creation, ready,
withdrawal to draft and pinned merge. It excludes direct pushes to `main`. The guard still refuses `GH_REPO`, any
other host and either variable in the command. L69 and the checkout, origin, branch and review checks still apply.

Guard test:

- `ANTI-REGRESSION: 763 a placed job claims and publishes only its own reviewed branch` in `scripts/lib/coordinator-home.test.mjs`
