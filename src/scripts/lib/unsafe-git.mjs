// unsafe-git.mjs: Git and Home checkout refusals shared by the Claude and Codex PreToolUse(Bash) guards, plus
// cleanup-specific permission for the Claude root hook. The hooks supply checkout facts; direct unit
// tests cover the policy and subprocess tests cover its wiring. The rules read nothing, except that a
// home ready, merge or draft reads the home job worktrees through the hook's `homeJobs`, the hooks-path
// arming step reads the home project list of the checkout it runs in (home-project.mjs), a
// pre-approved run session's publish is judged on git and GitHub reads (merge-evidence.mjs), and so is
// every session's ready and merge for the settings hold below. For a repository-marked job the
// hook's `isEnrolledHomeRoot` checks the Git top level of a project tool's candidate directories.
//
// The rules, judged on each plainly written command segment of an agent's shell call:
//   project tools in the Home root checkout, including subfolders, in repository-marked jobs only
//                            -> stray files block Home updates. Covers npm, npx, pnpm, yarn, bun,
//                                bunx, pip, pip3, cargo, vitest, jest, pytest, playwright, aws, az,
//                                gcloud, wrangler, firebase, vercel, the supported database test
//                                runner, psql, mysql, prisma, node --test, go test and python or
//                                python3 -m pytest, also after the first standalone -- of a plain
//                                node scripts/run-log.mjs call.
//                                Unresolved directories alone do not identify Home. Scripts and
//                                other wrappers are opaque apart from the plain env prefix below.
//   git push / gh pr create / ready / merge in a pre-approved run session
//                            -> judged at the one directory the segment resolves to after a `cd`
//                                or `-C` in the chain, and refused where none resolves: the session
//                                acts only in its origin repository (no GH_REPO or -R, GH_HOST only
//                                as publicationOverride permits, --repo only in the home forms below
//                                and the home draft
//                                `gh pr create --repo github.com/<owner>/<name> --head job/<n> --base
//                                main --draft --title <title> --body-file <file>`, admitted only from
//                                exactly one home job worktree with that origin on job/<n>, the
//                                session's card where it is bound to one; gh acting on origin, no
//                                remote.origin.pushurl) from its own
//                                job/<n> branch; a push names origin and only its own branch, plus
//                                main for a Herdr job, with no `+` or empty-source refspec, --all,
//                                --mirror, --delete, -d, --prune, --tags, --follow-tags or
//                                remote.origin.push, and a push naming no destination needs
//                                @{push} to be its own branch; a ready or merge is refused while the
//                                card carries show-me-first or its labels cannot be read. A Herdr job
//                                also readies and merges only a pull request whose head is HEAD,
//                                pushes main only as the checked squash, and needs its saved
//                                write-up, read at the worktree top, and published body to name that
//                                head on their `Reviewed commit:` line. Taking a pull request back to
//                                draft (`gh pr ready` whose last --undo is true) is always admitted.
//                                Judged only when the hook passes `{ preApproved }`.
//   gh pr ready / merge aimed at another repository
//                            -> a -R, --repo or URL after the subcommand, or GH_REPO or GH_HOST in
//                                the command, in every session, except, from a home, exactly
//                                `gh pr ready [--undo] --repo github.com/<owner>/<name> <n>` where a
//                                home job worktree (homeJobWorktrees in checkout-context.mjs) has
//                                that origin, and `gh pr merge --squash --delete-branch
//                                --match-head-commit <full commit> --repo github.com/<owner>/<name>
//                                <n>` where such a worktree's HEAD is that commit, with no GH_REPO or
//                                GH_HOST in the command and only a placed job's inherited github.com
//                                host allowed in the environment. The explicit host keeps gh on
//                                github.com whatever host it would default to, so a bare
//                                <owner>/<name> is refused. A pre-approved run session publishes
//                                those from that one worktree.
//                                Known limit: an agent that deliberately fakes a worktree can pass, as
//                                with every accident-catcher
//   a Herdr job's command that clears its card's show-me-first marker
//                            -> only the owner removes it: `gh issue edit --remove-label` naming
//                                it, `gh label delete` naming it or `edit` renaming it, `gh api`
//                                with a `-X` or `--method` of PUT, PATCH or DELETE on an issue's
//                                labels or on the marker among them, or of PATCH or DELETE on the
//                                repository's marker label, and the `show-first` off forms of
//                                scripts/owner-queue.mjs and the Queue panel's queue.mjs; a gh
//                                command is read without `-R` or `--repo`. Judged only for a
//                                `coordinated` or `codexHerdr` job, or a Codex Herdr terminal whose
//                                binding could not be read.
//   a Herdr job's command that approves its own deferred findings
//                            -> only the owner approves them: `gh api` on a repository's
//                                `statuses/<sha>` with a `-f`, `-F`, `--field` or `--raw-field`
//                                value `context=` the owner-deferral context in any letter case, and
//                                the `approve-deferral` form of scripts/owner-queue.mjs; read and
//                                judged as the show-me-first rule above.
//   gh pr ready (not --undo) / gh pr merge, --disable-auto included, of a pull request holding a
//   settings change past Tier 2, and any gh pr merge
//                            -> in every session, refused while the owner's approval at the head GitHub
//                                reports for the pull request it targets does not cover the change,
//                                and any merge of any pull request, with or without --auto, refused
//                                unless its --match-head-commit is that head, since gh can arm an
//                                auto-merge without --auto where a merge queue is required
//                                (pullSettingsRefusal in merge-evidence.mjs). The target is the
//                                command's one positional word, past the values of -b, --body, -F,
//                                --body-file, -t, --subject, --match-head-commit, -A, --author-email,
//                                -R and --repo, or the current branch's pull request where it has none;
//                                --undo is read as gh reads it, its last value winning, so only a final
//                                true --undo is a withdrawal; more than one, a pull request of a repository or host other than
//                                origin's, a directory the walk cannot
//                                resolve, a head that is not local and a read that fails refuse.
//                                A quoted empty argument, such as --body '', is dropped, so the word after
//                                it is read as its value: a known limit that only refuses (--body= is read). A home
//                                session is judged in its first matching home job worktree. A Herdr
//                                job's is judged by publishCheck at its verified HEAD instead
//   gh pr merge naming --match-head-commit more than once
//                            -> in every session, refused: gh merges under the last one; a value-taking
//                                option's value naming it, such as a --subject, is no pin
//   a raw write of the owner's settings approval
//                            -> in every session, `gh api` on a repository's `statuses/<sha>` with a
//                                field value `context=` the owner-settings context, read as the deferral
//                                rule below reads its context; a Herdr job also never runs settings.mjs
//                                `approve-settings`, read as that rule reads `approve-deferral`, while
//                                any other session meets the owner's permission prompt there
//   a Herdr job's command that turns on Chief delegation
//                            -> only the owner opens the window: `delegate on` of the Queue panel's
//                                queue.mjs, by node with the script path ending
//                                .agents/herdr/fabraik-queue/queue.mjs; `delegate status`, `off`,
//                                `check` and `digest` stay open. An accident-catcher (AGENTS.md
//                                guarantee 1), read and judged as the show-me-first rule above.
//   git commit --no-verify   -> skips the pre-commit gates
//   git push --no-verify     -> skips the lint pre-push hook
//   git -c core.hooksPath=… / git --config-env core.hooksPath=… (or `--config-env=…`)
//                            -> points git at other hooks for that command, so the commit, merge
//                                and push hooks are skipped; refused among git's own options on any
//                                subcommand and whatever the value
//   git config core.hooksPath <other than .githooks> / --unset / unset
//                            -> disarms the hooks for every later command in the repository, its
//                                worktrees included; only the arming step and a read that ends at
//                                the key pass
//   git config core.hooksPath .githooks in a home's enrolled project checkout
//                            -> the arming step, refused where the checkout it runs in, after a `cd`
//                                or `-C`, is the clone at <home>/projects/<name> or a job worktree
//                                of it that homeProjectUse answers usable: an enrolled project
//                                keeps zero Fabraik git settings. Known limit: a subfolder of that
//                                checkout, and a home whose list or settings cannot be read
//   git push --force / -f    -> unsafe overwrite (--force-with-lease is ALLOWED)
//   git filter-branch        -> history rewrite
//   git worktree add -B / --force / -f
//                            -> -B resets a branch that already exists to the start point, dropping
//                                the commits only it held, and --force overrides git's refusal to
//                                check out a branch another worktree holds or to reuse a missing or
//                                locked worktree's path; read in the spellings git takes (`-qB`,
//                                `-df`, `-Bmain`, `--fo`), quoted or escaped included
//   git worktree add <path holding .claude/worktrees/ and then a `..` step>
//                            -> climbs back out of the job worktrees folder
//   git worktree remove --force / -f
//                            -> deletes the worktree's uncommitted and untracked changes, and,
//                                given twice, a locked worktree
//   gh pr merge --admin      -> merges past the required checks, in every session, quoted or escaped
//                                included
//   git commit / checkout / switch / branch <new> / merge (not --ff-only) / cherry-pick / revert /
//   rebase / am in the root checkout; commit, branch and switch pass in one Fabraik does not manage
//                            -> the root is the integration checkout: it stays on main and
//                                nothing is branched, switched, or committed there; a job runs in
//                                a linked worktree. Judged only when the hook passes
//                                `checkout` ({ cwd, isRootCheckout(dir), isUnmanaged(dir), platform }, resolved in
//                                scripts/lib/checkout-context.mjs); `git switch main`,
//                                `git branch -d`, pulls, and worktree upkeep stay allowed
//   branch work, claims and startups from a Codex job a home launched for an enrolled project
//                            -> its branch work above is refused unless every directory the walk
//                                resolves, after each `cd` and `-C`, lies inside the job worktree its
//                                checkout proof bound; an unresolved directory, --git-dir or
//                                --work-tree refuses. Before that worktree exists or after, a plainly
//                                written board claim or home job startup naming another card or
//                                project than its binding's is refused, as is a repository-job
//                                startup; a read-only `--check` claim or fifth-argument
//                                `--preflight-only` startup is admitted. Judged only when the hook
//                                passes `homeCodex`
//   a home Codex caller whose identity proof failed, or a read-only seat marked FABRAIK_SEAT_ROLE
//                            -> the restricted floor: its reads run, while its publish, every claim
//                                and startup but the read-only forms above, every branch mutation
//                                (pulls, resets, every clean, `switch main`, branch deletion, renaming,
//                                copying and upstream changes, a fast-forward or aborted merge, and
//                                `git worktree add` included) and the owner-only commands are refused; the publish,
//                                claim, startup and branch refusals name the failed proof. Judged
//                                when the hook passes `homeCodex` with a non-empty `refusal`
//
// The guard is an accident-catcher for an agent's own plainly written tool calls, not a security
// boundary (AGENTS.md guarantee 1), except where it bounds a command the permission list runs
// unprompted: the --admin, other-repository and worktree add rules read the options of such a
// command quoted or escaped too. A manual command in your own terminal is not a tool call, so
// your escape hatch survives. It reads the command text with regular expressions and does not
// tokenise it. A git or gh invocation is read bare or path-qualified, with its name in any letter
// case (`Git push --force` runs the real binary on a case-insensitive volume, while subcommands and
// flags stay exact), after leading `NAME=value` assignments, and a git invocation also after one
// plain `env` prefix (`env`, then any of `-i`, `-`, `--ignore-environment`, `--`, `-u NAME`,
// `--unset=NAME`, then assignments). `gh pr merge` and `gh pr ready` are found anywhere in a
// segment after a blank, `(`, a backtick or `&`. Quoted spans and heredoc bodies are data, not
// invocations, and are blanked before the rules look, so a commit message or pull request body that
// mentions `--force` trips nothing; a backslash-escaped quote opens and closes no span.
// Known limits, spellings no rule reads: a quoted, escaped, variable or substituted command word,
// option, key or path, except the unprompted commands' options above; a command inside a substitution, a shell wrapper (`time`, `command`,
// `sh -c`) or any other `env` form; a bundled short push flag such as `-fq`; a hooks-path override
// carried by the environment (`GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_PARAMETERS`); a backslash-newline
// or an escaped separator inside a command; and a `gh api` label write whose endpoint follows
// another option's value or whose labels travel in a field, a body file or a GraphQL query.
// The rules on the server bind only an identity that cannot bypass them. Where the administrator
// role may bypass them, which the direct route to `main` relies on, a push to `main` by that role is
// judged locally, by the pre-push hook with the gate as it stands on the remote's `main`. Git runs
// that hook from the checkout that pushes, so a push that skips it, or comes from a checkout whose
// copy of it was changed or from a machine where the git configuration or attribute files git reads
// for that push, at any level, were changed, is not judged. The permission prompt on a push is an
// approval checkpoint and not a boundary either: this guard reads the command an agent submits, not
// what a program started by that command does afterwards, so nothing here establishes that every way
// of publishing meets that prompt. A push that runs unprompted would need a boundary on the server
// first.
// The `git config` rule reads the words after `config`. When one of them is the key, the command
// passes only as a read (no word follows the key), as the arming step (the word after the key is
// `.githooks`, unquoted), or when its own key is read as another setting; every other unset form is
// refused. A word after the key is refused even when it looks like an option, because the older
// syntax stores it as the value: `git config core.hooksPath --get` sets the hooks path to `--get`.
// Put options before the key. The command's own key is read when the text after `config` is an
// optional first word `set`, `unset` or `get`; then only the options `--global`, `--system`,
// `--local`, `--worktree`, `--get`, `--get-all`, `--add`, `--replace-all`, `--unset`, `--unset-all`,
// `--all`, `--fixed-value`, and `-f`, `--file`, `--type`, `--default` and `--value` with a plain
// word, the long ones also glued with `=`; then a plain dotted key; then plain words that do not
// start with a dash; then, at the end only, plain redirections and a comment. A plain word is
// letters, digits and `_ . / : @ + , -`. When the command's key is another setting the command
// passes, although it names `core.hooksPath` as a value: `git config --unset user.name
// core.hooksPath` unsets `user.name`. Anything else keeps the refusal, and the scope is not judged,
// so a `--global` write is refused although the repository's own armed setting outranks it. A
// redirection is not a word, whether a blank precedes it or it is glued to the word before it
// (`core.hooksPath>/dev/null`), and neither is a trailing comment, so a read followed by either
// passes. A backslash-escaped blank does not end a word. An abbreviated `--unset-all` (`--unset-a`)
// is an unset, because git takes a unique prefix of a long option. An edit of the configuration
// file itself and a `git config` that removes or renames the whole `core` section are not judged.
import { posix, win32 } from 'node:path';
import { cloneHome, homeProjectUse, jobHome } from './home-project.mjs';
import { COMMIT_TEXT, DEFERRAL_CONTEXT, publicationOverride, publicationRunners, publishCheck, pullSettingsRefusal, SETTINGS_CONTEXT, SHOW_FIRST } from './merge-evidence.mjs';

export const CODEX_HERDR_UNAVAILABLE = 'a Codex Herdr job binding is unavailable';
const REASON_ADMIN = 'gh pr merge --admin merges past the required checks: drop --admin so the checks gate the merge';
const REASON_OTHER_REPOSITORY = 'gh pr ready and gh pr merge run unprompted, so they act only on this repository (AGENTS.md guarantee 1): drop -R, --repo, GH_REPO, GH_HOST and any pull request URL, and name the pull request by number';
const REASON_HOME_JOB = "gh pr ready and gh pr merge name another repository only for a home job worktree with that origin, and a merge only pinned to that worktree's HEAD (AGENTS.md guarantee 1): no job worktree under worktrees/<project>/<job> or projects/<project>/.claude/worktrees/<job> matches";
const REASON_HOME_PIN = "gh pr merge --repo merges only pinned: add --match-head-commit <full HEAD of the job worktree> in the home job reference's form, with --repo github.com/<owner>/<name>";
const REASON_ENROLLED_HOOKS = "git config core.hooksPath .githooks in a home's enrolled project checkout: the project's clone and its job worktrees keep zero Fabraik git settings, so the home's hooks are never armed there (AGENTS.md guarantee 1)";
// The home forms, read whole on a segment whose quoted spans are blanked. The repository is written with its github.com
// host, so gh acts on github.com whatever host it would default to; the capture is <owner>/<name> without the host.
const HOME_REPOSITORY = String.raw`github\.com\/([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)`;
const HOME_READY = new RegExp(String.raw`^gh pr ready (?:--undo )?--repo ${HOME_REPOSITORY} [1-9]\d*$`);
const HOME_MERGE = new RegExp(String.raw`^gh pr merge --squash --delete-branch --match-head-commit ([0-9a-f]{64}|[0-9a-f]{40}) --repo ${HOME_REPOSITORY} [1-9]\d*$`);
// The title and the body file are one word each, a quoted title blanked to `""`.
const HOME_CREATE = new RegExp(String.raw`^gh pr create --repo ${HOME_REPOSITORY} --head job\/([1-9]\d*) --base main --draft --title \S+ --body-file \S+$`);
const PINNED_PUSH = new RegExp(String.raw`^git push --no-follow-tags origin (${COMMIT_TEXT})\^\{object\}:refs/heads/main$`);
const NEVER_CLEARS_MARKER = `a Herdr job never clears the ${SHOW_FIRST} marker: the owner removes it`;
const NEVER_APPROVES_DEFERRAL = 'a Herdr job never approves its own deferred findings: the owner does';
const NEVER_WRITES_SETTINGS_APPROVAL = `no session writes the ${SETTINGS_CONTEXT} status raw: the owner approves a settings change past Tier 2 through settings.mjs approve-settings and its permission prompt (AGENTS.md owner gate 2)`;
const NEVER_APPROVES_SETTINGS = 'a Herdr job never approves its own settings change: the owner does';
// The value-taking flags of `gh pr ready` and `gh pr merge`, whose values are never the pull request they target. Known
// limit: a shell-escaped space inside such a value splits it, so the merge reads as naming more than one pull request and
// is refused (AGENTS.md guarantee 1).
const PULL_VALUE_FLAGS = ['-b', '--body', '-F', '--body-file', '-t', '--subject', '--match-head-commit', '-A', '--author-email', '-R', '--repo'];
// The spellings gh's flag parser reads as false in a boolean flag's `=` value, such as `--undo=false`.
const BOOLEAN_FALSE = ['0', 'f', 'F', 'false', 'FALSE', 'False'];
// gh keeps the last of a repeated flag's values, so a second --match-head-commit, an empty one included, would merge
// under a value the guard did not judge.
const REASON_PINS = 'gh pr merge names --match-head-commit more than once, and gh merges under the last, which the guard does not judge: name it once, with the full head';
const NEVER_DELEGATES = 'a Herdr job never turns on Chief delegation: the owner does';
const REASON_HOME_CODEX_WORKTREE = "a home's Codex job commits and does other branch work only in the job worktree it is bound to, with every `cd` and `-C` landing inside it (AGENTS.md guarantee 1)";
// The refusal the Codex hook gives a process whose environment carries FABRAIK_SEAT_ROLE, as the failed proof that holds
// it to the restricted floor.
export const READ_ONLY_SEAT = 'a read-only seat launch, marked FABRAIK_SEAT_ROLE, publishes, claims, starts and branches nothing (AGENTS.md guarantee 1)';
const isMarker = (name) => name.trim().toLowerCase() === SHOW_FIRST;

// A home Codex refusal, naming first the failed proof that holds the caller to the restricted floor, where there is one.
const homeCodexRefusal = (homeCodex, reason) => (homeCodex.refusal ? `${homeCodex.refusal}: ${reason}` : reason);

// The refusal for a home's Codex job's claim or startup naming another card or project than its binding's, or starting
// a repository job, judged on the shell words each script receives, at the positions its own argument reader gives them
// (`parseArgs` in resume-start.mjs, board-claim's reader), before and after its worktree exists. A read-only `--check`
// claim or a fifth-argument `--preflight-only` startup names any card because it writes nothing. Words are compared as
// written: an expansion or substitution, a redirection, a node option before the script, and any other launcher or path
// spelling of either script are not read, and an unrecognised command is admitted, the known limit of this accident-catcher.
function foreignStartReason(segments, homeCodex) {
  const refusal = homeCodexRefusal(homeCodex, `a home's Codex job claims and starts only its bound card ${homeCodex.card ?? 'of no binding'} of project ${homeCodex.project || 'of no binding'} (AGENTS.md guarantee 1)`);
  const own = (project, card) => Boolean(homeCodex.project) && project === homeCodex.project && card === String(homeCodex.card);
  for (const words of segments) {
    if (words[0] !== 'node') continue;
    const args = words.slice(2);
    if (words[1] === 'scripts/resume-start.mjs') {
      if (args[0] === '--repo-job') return refusal;
      if (args[0] === '--home-job' && !(args.length === 5 && args[4] === '--preflight-only') && !own(args[1], args[2])) return refusal;
    } else if (words[1] === 'scripts/board-claim.mjs') {
      if (args.length === 1 && args[0] === '--help') continue;
      if (args.includes('--check') && !args.includes('--runtime')) continue;
      const at = args.indexOf('--project');
      if (at < 0 || args.indexOf('--project', at + 1) >= 0 || !own(args[at + 1], args[0])) return refusal;
    }
  }
  return '';
}

// Whether `dir` is a checkout of a home's enrolled project: a job worktree, or the clone at <home>/projects/<name>, that
// homeProjectUse answers usable. A list, settings or git read that fails reads as no such checkout, the hooks-path rule's
// known limit.
function enrolledCheckout(dir) {
  try {
    if (homeProjectUse({ home: jobHome(dir), find: { job: dir } }).use === 'usable') return true;
    // A refused job goes on to the clone question, and a refused clone is deliberately no such checkout, so arming passes.
    return homeProjectUse({ home: cloneHome(dir), find: { position: dir } }).use === 'usable';
  } catch {
    return false;
  }
}

// Whether a Herdr job's command, split into `segments` of words, clears its card's show-me-first marker, as the forms
// the header lists do. Each segment comes without its leading assignments, and a gh segment is read without gh's `-R`
// or `--repo` option wherever it sits. The marker name is matched trimmed and in any letter case, also inside a comma
// list.
function clearsMarker(segments) {
  return segments.some((segment) => {
    let words = segment;
    if (isGh(words)) {
      words = withoutRepo(words);
      const [, noun, verb, ...rest] = words;
      if (noun === 'issue' && verb === 'edit') {
        return rest.some((word, at) => {
          const value = word === '--remove-label' ? rest[at + 1] : /^--remove-label=([\s\S]*)$/.exec(word)?.[1];
          return value !== undefined && value.split(',').some(isMarker);
        });
      }
      if (noun === 'label' && verb === 'delete') return rest.some(isMarker);
      // Recolouring or redescribing the marker leaves it on the card; renaming it does not.
      if (noun === 'label' && verb === 'edit') return rest.some(isMarker) && rest.some((word) => /^(?:-n|--name(?:=|$))/.test(word));
      if (noun === 'api') return apiClearsMarker(words.slice(2));
    }
    const script = words.findIndex((word) => /(?:^|\/)(?:owner-)?queue\.mjs$/.test(word));
    if (script === -1) return false;
    const after = words.slice(script + 1);
    if (/owner-queue\.mjs$/.test(words[script])) {
      return after.includes('show-first') && after.some((word, at) => word === '--state=off' || (word === '--state' && after[at + 1] === 'off'));
    }
    const operands = after.filter((word, at) => !word.startsWith('-') && after[at - 1] !== '--home');
    return operands[0] === 'show-first' && operands.includes('off');
  });
}

const isGh = (words) => /^(?:\S*\/)?gh$/i.test(words[0] ?? '');

// A gh segment's words without gh's `-R` or `--repo` option wherever it sits.
const withoutRepo = (words) => {
  const repo = (word) => word === '-R' || word === '--repo';
  return words.filter((word, at) => !repo(word) && !repo(words[at - 1]) && !word.startsWith('--repo='));
};

const FIELD_FLAGS = ['-f', '-F', '--field', '--raw-field'];
const STATUSES_ENDPOINT = /^\/?repos\/[^/]+\/[^/]+\/statuses\/[^/?#]+(?:[?#][\s\S]*)?$/;

// Whether a segment, as clearsMarker takes it, is a `gh api` call to a commit's statuses whose method is not GET and
// whose field value `context=` is `context` in any letter case.
const writesStatus = (segment, context) => {
  if (!isGh(segment)) return false;
  const words = withoutRepo(segment);
  return words[1] === 'api' && words.some((word) => STATUSES_ENDPOINT.test(word))
    && !words.some((word, at) => ['-X', '--method'].includes(words[at - 1]) && word.toUpperCase() === 'GET')
    && words.some((word, at) => FIELD_FLAGS.includes(words[at - 1]) && word.startsWith('context=')
      && word.slice('context='.length).toLowerCase() === context);
};

// Whether a segment runs the script `name` with `verb`, by `node` with the script as its first argument or by the script
// path itself.
const runsScript = (segment, name, verb) => {
  const script = /(?:^|\/)node$/.test(segment[0] ?? '') ? 1 : 0;
  const path = segment[script] ?? '';
  return (path === name || path.endsWith(`/${name}`))
    && segment.slice(script + 1).find((word) => !word.startsWith('-')) === verb;
};

// Whether a Herdr job's command, split into `segments` as clearsMarker takes them, gives the owner's approval of its
// deferred findings: a status write of DEFERRAL_CONTEXT, or a segment that runs owner-queue.mjs `approve-deferral`. An
// accident-catcher (AGENTS.md guarantee 1). Known limit: a context sent through `--input`, a glued field flag, a glued
// method flag, a node option before the script and other spellings it does not read.
const approvesDeferral = (segments) => segments.some((segment) => writesStatus(segment, DEFERRAL_CONTEXT) || runsScript(segment, 'owner-queue.mjs', 'approve-deferral'));

// Whether a Herdr job's command, split into `segments` as clearsMarker takes them, turns on Chief delegation: a segment
// that runs the Queue panel's queue.mjs `delegate on`, its operands read as clearsMarker reads them. An accident-catcher
// (AGENTS.md guarantee 1). Known limit: the spellings approvesDeferral lists.
function turnsOnDelegation(segments) {
  return segments.some((segment) => {
    const script = segment.findIndex((word) => /(?:^|\/)\.agents\/herdr\/fabraik-queue\/queue\.mjs$/.test(word));
    if (script === -1) return false;
    const after = segment.slice(script + 1);
    const operands = after.filter((word, at) => !word.startsWith('-') && after[at - 1] !== '--home');
    return operands[0] === 'delegate' && operands[1] === 'on';
  });
}

// Whether `gh api` with `args` clears the marker: a write to an issue's labels that removes it or replaces them all,
// or a delete or edit of the marker label itself. The method is the value of `-X` or `--method`, and the endpoint the
// first other word that is not an option.
function apiClearsMarker(args) {
  let method;
  let endpoint;
  for (let at = 0; at < args.length; at += 1) {
    const word = args[at];
    if (word === '-X' || word === '--method') method = args[(at += 1)]?.toUpperCase();
    else if (word.startsWith('--method=')) method = word.slice('--method='.length).toUpperCase();
    else if (!word.startsWith('-')) endpoint ??= word;
  }
  // A label named in the path is read as written; a percent-encoded name is a spelling the guard does not read.
  const path = (endpoint ?? '').replace(/[?#][\s\S]*$/, '');
  const issueLabel = /(?:^|\/)issues\/\d+\/labels(?:\/([^/]+))?$/.exec(path);
  if (issueLabel) return ['PUT', 'PATCH', 'DELETE'].includes(method) && (issueLabel[1] === undefined || isMarker(issueLabel[1]));
  const repoLabel = /(?:^|\/)repos\/[^/]+\/[^/]+\/labels\/([^/]+)$/.exec(path);
  return repoLabel !== null && ['PATCH', 'DELETE'].includes(method) && isMarker(repoLabel[1]);
}

// Returns a reason string when `cmd` should be blocked, or "" when it's allowed. `checkout` is the
// hook's working-directory context, `{ cwd, isRootCheckout(dir), isUnmanaged(dir), platform }`, whose platform picks the
// path rules the walk resolves with; without it the root-checkout rule is not judged, and every other
// rule is unchanged. `preApproved`, `{ boundCard, coordinated }` plus the optional `appJob`, `codexHerdr`, `bound` and
// runner injections publishCheck takes, identifies a pre-approved run; a `start` or `tracker` it carries is not read.
// `coordinated` marks a Claude Herdr job, `bound` carries a Claude job's repository id and registered checkout, and
// `codexHerdr` carries the verified Codex job binding.
// `appRun` marks an enrolled native session; `runUnavailable` is a refusal used for publication when
// native classification failed. Either protects the reserved metadata name.
// `runMarkUnreadable` is the cause where a desktop app session's first message, which may hold a run mark, cannot
// be read: that session publishes nothing. `herdrTerminal` marks a Codex Herdr job terminal whose binding could not be
// read, or a caller at the restricted floor: it publishes nothing, as `runUnavailable` says, and still never clears the
// show-me-first marker.
// `homeJobs` returns the home job worktrees, read only for a home form, and `env` is the environment gh would inherit.
// `homeCodex` marks a Codex job a home launched for an enrolled project, or a caller the hook holds to the restricted
// floor: `refusal` is why its identity proof failed, which holds it to that floor, where its reads run and every branch
// mutation and `git worktree add` are refused, and `worktree` is the job worktree its checkout proof bound, '' where that
// proof failed;
// `card` and `project` are its binding's card and enrolled project name, set whether or not the checkout proof held.
/** @typedef {Omit<import('./merge-evidence.mjs').PublicationOptions, 'pinnedPull' | 'pinnedSource' | 'cwd' | 'repository'> & { start?: string, tracker?: string }} PreApprovedRun */
/** @typedef {{ path: string, head: string, branch: string, repository: string }} HomeJob */
// `publication` injects the git and gh runners the settings hold reads with, defaulting to publicationRunners'.
/** @typedef {{ preApproved?: PreApprovedRun | null, appRun?: boolean, runUnavailable?: string, runMarkUnreadable?: string, herdrTerminal?: boolean, homeJobs?: () => HomeJob[], isEnrolledHomeRoot?: (dir: string) => boolean, env?: NodeJS.ProcessEnv, homeCodex?: { refusal: string, worktree: string, card?: number, project?: string }, publication?: { git?: (args: string[], cwd?: string) => string, exec?: (args: string[]) => string } }} BlockOptions */

/**
 * @param {string | undefined} cmd
 * @param {{ cwd?: string, isRootCheckout: (dir: string) => boolean, isUnmanaged?: (dir: string) => boolean, platform?: NodeJS.Platform }} [checkout]
 * @param {BlockOptions} [options]
 */
export function blockReason(cmd, checkout, {
  preApproved = null, appRun = false, runUnavailable = '', runMarkUnreadable = '', herdrTerminal = false, homeJobs = () => [], env = process.env,
  homeCodex = undefined, isEnrolledHomeRoot, publication = {},
} = {}) {
  cmd = cmd ?? "";
  const codexHerdr = preApproved?.codexHerdr;
  const herdrJob = codexHerdr || preApproved?.coordinated;
  // Check submitted text, including quoted paths, without importing the Git-spawning checkout module.
  if ((appRun || runUnavailable) && cmd.includes('fabraik-app-run')) {
    return 'a native app run session must leave its binding metadata to the coordinator';
  }
  // Widen each letter of a name to its own class rather than using a regex `i` flag, which would
  // also loosen every option match in the same expression (`-F` for `-f`, `-D` for `-d`).
  const ci = (name) => [...name].map((ch) => (/[a-z]/.test(ch) ? `[${ch.toUpperCase()}${ch}]` : ch)).join('');
  // An odd run of backslashes before a character escapes it; an even run is literal backslashes.
  const escapedAt = (text, at) => {
    let run = 0;
    while (text[at - 1 - run] === '\\') run += 1;
    return run % 2 === 1;
  };
  // A `#` here would start a word, and so a comment, at the start of `text` or after an unescaped
  // blank or operator. A backslash-newline pair joins two lines, so the character before the pairs
  // decides. `text` is the scan's output, where a comment's text is already gone, so a comment line
  // ending in a backslash continues nothing.
  const startsWord = (text) => {
    let at = text.length;
    while (text[at - 1] === '\n' && escapedAt(text, at - 1)) at -= 2;
    return at === 0 || (/[\s;&|(]/.test(text[at - 1]) && !escapedAt(text, at - 1));
  };
  // deheredoc — replace each heredoc operator with `<<HEREDOC` and drop its body, nothing else.
  // A body starts after the next UNQUOTED newline (POSIX XCU 2.7.4), so words after `<<WORD` on the
  // operator line are argv and survive; a `<<WORD` inside quotes is prose and opens no pairing; `<<<`
  // is a here-string and opens none either. The scan carries shell quote state and skips body text,
  // so an apostrophe in a body cannot poison it, and it queues the operators on one line so
  // `cat <<A <<B` consumes A's body then B's. The terminator test tolerates surrounding blanks and a
  // trailing \r, because a body left visible is the false-block this pass exists to prevent.
  // A backslash outside single quotes is copied together with the character it escapes and the pair
  // is read as nothing: an escaped quote toggles no quote state, an escaped `#` starts no comment,
  // an escaped `<` opens no pairing, an escaped `(` or `)` opens or closes no arithmetic, and an
  // escaped newline does not end the operator line, so the body starts after the next unescaped
  // one. Inside single quotes a backslash is a character and the next `'` closes the span. A shell
  // comment keeps its `#` and loses its text up to the newline, and a `<<` between `((` and `))` is
  // an arithmetic shift, so neither opens a pairing or a quoted span. A `#` starts a comment only at
  // the start of a word, which `startsWord` judges on the text already copied: after a
  // backslash-escaped blank or operator it continues the word and the rest of the line stays live.
  // Not modelled, named rather than hidden: a `<<\EOF` or `<<""EOF` delimiter, which is no operator
  // here, so its body stays live text and a quote character in it can pair with a later one and hide
  // the lines between, a delimiter the pattern reads only in part (`<<E\OF`, `<<E"OF"`, `<<EOF-x`),
  // which is paired by the part it read, so the lines between the shell's terminator and a later line
  // of that part are dropped as a body and not seen, a heredoc operator straight after an escaped `<`
  // (`\<<<EOF`), and a heredoc inside "$(…)", which the shell re-parses and this scan does not
  // re-enter.
  const HEREDOC_OPERATOR = /^<<-?[ \t]*(['"]?)(\w+)\1/;
  const deheredoc = (() => {
    let out = '';
    let index = 0;
    let inSingle = false;
    let inDouble = false;
    let inArithmetic = false;
    let pending = [];
    while (index < cmd.length) {
      const ch = cmd[index];
      if (ch === '\\' && !inSingle) { out += cmd.slice(index, index + 2); index += 2; continue; }
      if (ch === "'" && !inDouble) { inSingle = !inSingle; out += ch; index += 1; continue; }
      if (ch === '"' && !inSingle) { inDouble = !inDouble; out += ch; index += 1; continue; }
      const unquoted = !inSingle && !inDouble;
      if (unquoted && ch === '#' && startsWord(out)) {
        const lineEnd = cmd.indexOf('\n', index);
        out += ch;
        index = lineEnd === -1 ? cmd.length : lineEnd;
        continue;
      }
      if (unquoted && (ch === '(' || ch === ')') && cmd[index + 1] === ch) {
        inArithmetic = ch === '(';
        out += ch + ch;
        index += 2;
        continue;
      }
      if (
        ch === '<' && cmd[index + 1] === '<'
        && cmd[index + 2] !== '<' && cmd[index - 1] !== '<'
        && unquoted && !inArithmetic
      ) {
        const operator = HEREDOC_OPERATOR.exec(cmd.slice(index));
        if (operator) {
          pending.push(operator[2]);
          out += '<<HEREDOC';
          index += operator[0].length;
          continue;
        }
      }
      out += ch;
      index += 1;
      if (ch === '\n' && !inSingle && !inDouble && pending.length) {
        for (const word of pending) {
          const hit = new RegExp('^[ \\t]*' + word + '[ \\t]*\\r?$', 'm').exec(cmd.slice(index));
          if (!hit) break;
          index += hit.index + hit[0].length;
        }
        pending = [];
      }
    }
    return out;
  })();
  // Git, gh and project tools can be path-qualified or bare, after any leading variable assignments
  // (`GIT_AUTHOR_NAME=x git commit`, `GH_TOKEN=x gh pr merge`). Git and project tools may also
  // follow one plain `env` prefix (`env FOO=1 git push`).
  const EXEC_PATH = String.raw`(?:\S*\/)?`;
  // -R/--repo is inherited by `gh pr`, so it is valid before `pr` or before the subcommand.
  const GH_REPO_OPT = String.raw`(?:-R\S+|--repo=\S+|(?:-R|--repo)\s+\S+)\s+`;
  const GH_EXEC = String.raw`${EXEC_PATH}${ci('gh')}`;
  // Merge and ready are detected anywhere in the segment before assignment stripping (after a wrapper,
  // glued to a lone `&`, inside an unquoted `$(` or backticks, or captured by an assignment such as
  // `out=$(gh pr merge ...)`).
  const GH_PR_MERGE = new RegExp(String.raw`(?:^|[\s(\`&])${GH_EXEC}\s+(?:${GH_REPO_OPT})*pr\s+(?:${GH_REPO_OPT})*merge\b`);
  const GH_PR_READY = new RegExp(String.raw`(?:^|[\s(\`&])${GH_EXEC}\s+(?:${GH_REPO_OPT})*pr\s+(?:${GH_REPO_OPT})*ready\b`);
  const ADMIN = /(?:^|\s)--admin(?:\s|=|$)/;
  // Git reads a configuration key in any letter case.
  const HOOKS_PATH_KEY = String.raw`${ci('core')}\.${ci('hookspath')}`;
  // Blank every quoted span ONCE, before any splitting or matching. A quoted mention is data (`git
  // commit -m "mentions --no-verify"`, a PR body citing `--draft`), and blanking a quoted newline
  // keeps a multi-line body from stranding a later `--draft` in its own segment. Both span patterns
  // match newlines, so a multi-line span is blanked whole. A backslash outside single quotes is
  // matched together with the character it escapes and returned as written, so an escaped quote
  // opens and closes no span and the blanker agrees with the scan above. A quoted path after `cd` or
  // `-C` is a relocation the root-checkout walk below must follow, and this checkout's own directory
  // carries a space, so it is blanked to a whitespace-free ␀<n>␀ placeholder instead of `""` and
  // kept aside for relocate(). Planted inside the one pass so quote pairing stays the blanker's own:
  // a separate scan once paired an apostrophe inside a double-quoted span with a later single quote
  // and swallowed live argv (pinned by test).
  const quotedPaths = [];
  const ESCAPED = String.raw`\\[\s\S]`;
  const QUOTED_SPAN = String.raw`'[^']*'|"(?:[^"\\]|\\[\s\S])*"`;
  const WORD_PIECE = String.raw`${ESCAPED}|${QUOTED_SPAN}|[^\s;&|<>()]`;
  // A word as the shell hands it on: each escaped character, quoted span and bare character of it, unquoted and joined.
  const unquoteWord = (word) => word.replace(new RegExp(WORD_PIECE, 'g'), (piece) => (piece.length === 1 ? piece : piece[0] === '\\' ? piece[1] : piece.slice(1, -1)));
  // The command is read as segments of such words, split at each unquoted separator, with the assignments that lead a
  // segment left out. The words are read as Bash reads them: line continuations outside single quotes are removed and a
  // word-initial `#` comment is dropped.
  /** @type {string[][]} */
  const segments = [[]];
  const bashText = deheredoc.replace(new RegExp(`${QUOTED_SPAN}|${ESCAPED}`, 'g'), (span) => {
    if (span[0] === "'") return span;
    if (span[0] === '"') return span.replace(/\\[\s\S]/g, (pair) => (pair === '\\\n' ? '' : pair));
    return span === '\\\n' ? '' : span;
  });
  for (const [, comment, word] of bashText.matchAll(new RegExp(String.raw`(#[^\n]*)|((?:${WORD_PIECE})+)|[;&|()\n]`, 'g'))) {
    if (comment !== undefined) continue;
    if (word === undefined) segments.push([]);
    else if (/** @type {string[]} */ (segments.at(-1)).length || !/^\w+=/.test(word)) /** @type {string[]} */ (segments.at(-1)).push(unquoteWord(word));
  }
  if (segments.some((segment) => writesStatus(segment, SETTINGS_CONTEXT))) return NEVER_WRITES_SETTINGS_APPROVAL;
  if (herdrJob || herdrTerminal) {
    if (segments.some((segment) => runsScript(segment, 'settings.mjs', 'approve-settings'))) return NEVER_APPROVES_SETTINGS;
    if (clearsMarker(segments)) return NEVER_CLEARS_MARKER;
    if (approvesDeferral(segments)) return NEVER_APPROVES_DEFERRAL;
    if (turnsOnDelegation(segments)) return NEVER_DELEGATES;
  }
  if (homeCodex) {
    const foreign = foreignStartReason(segments, homeCodex);
    if (foreign) return foreign;
  }
  const sanitized = deheredoc.replace(new RegExp(String.raw`${ESCAPED}|${QUOTED_SPAN}`, 'g'), (span, offset, whole) => {
    if (span[0] === '\\') return span;
    if (/(?:^|[\s;&|(])(?:cd|-C)[ \t]+$/.test(whole.slice(0, offset)) && /^(?:[\s;&|)]|$)/.test(whole.slice(offset + span.length))) {
      return `␀${quotedPaths.push(span.slice(1, -1)) - 1}␀`;
    }
    return '""';
  });
  // The same text with each word that the shell hands on as one plain word unquoted, so a quoted or escaped option of
  // an unprompted command is read as the option; any other word is blanked as `sanitized` blanks it, so both texts split
  // into the same segments.
  const plainText = deheredoc.replace(new RegExp(`(?:${WORD_PIECE})+`, 'g'), (word) => {
    const bare = unquoteWord(word);
    return /^[^\s;&|<>()'"\\]*$/.test(bare) ? bare : word.replace(new RegExp(`${ESCAPED}|${QUOTED_SPAN}`, 'g'), (span) => (span[0] === '\\' ? span : '""'));
  });
  const GIT_OPT_WITH_ARG = String.raw`(?:-C|-c|--git-dir|--work-tree|--namespace|--config-env)\s+\S+\s+`;
  const GIT_EXEC = String.raw`${EXEC_PATH}${ci('git')}`;
  const ENV_PREFIX = String.raw`${EXEC_PATH}${ci('env')}\s+(?:(?:-i|-|--ignore-environment|--|-u\s*\w+|--unset(?:=|\s+)\w+)\s+)*(?:\w+=\S*\s+)*`;
  const GIT_START = String.raw`^(?:${ENV_PREFIX})?${GIT_EXEC}`;
  const TOOL_START = String.raw`^(?:${ENV_PREFIX})?${EXEC_PATH}`;
  const RUN_LOG = new RegExp(String.raw`${TOOL_START}node\s+${EXEC_PATH}scripts/run-log\.mjs(?:\s+\S+)*?\s+--\s+`);
  const DATABASE_RUNNER = 'supabase test db'.split(' ')[0];
  const PROJECT_TOOL = new RegExp(String.raw`${TOOL_START}(?:npm|npx|pnpm|yarn|bun|bunx|pip|pip3|cargo|vitest|jest|pytest|playwright|aws|az|gcloud|wrangler|firebase|vercel|${DATABASE_RUNNER}|psql|mysql|prisma|node\s+--test|go\s+test|python3?\s+-m\s+pytest)(?=\s|$)`);
  const GIT_INVOCATION_PREFIX = String.raw`${GIT_START}\s+(?:${GIT_OPT_WITH_ARG}|-\S+\s+)*`;
  const GIT_COMMIT = new RegExp(String.raw`${GIT_INVOCATION_PREFIX}commit\b`);
  const GIT_PUSH = new RegExp(String.raw`${GIT_INVOCATION_PREFIX}push\b`);
  const GIT_FILTER_BRANCH = new RegExp(String.raw`${GIT_INVOCATION_PREFIX}filter-branch\b`);
  // Git bundles short options (`-qf`) and takes a value glued on (`-Bmain`), and only `-b` and `-B`
  // take one, so a short word forces when its `f` comes before any `b` or `B` and resets a branch when
  // `B` is the first of them; git also takes a unique prefix of a long option (`--fo`).
  const GIT_WORKTREE = new RegExp(String.raw`${GIT_INVOCATION_PREFIX}worktree\s+(add|remove)(?=\s|$)(.*)$`);
  const WORKTREE_FORCE = /^(?:--f(?:o(?:r(?:ce?)?)?)?$|-[^-bB]*f)/;
  const WORKTREE_RESET = /^-[^-bB]*B/;
  const UNDER_WORKTREES = /\.claude\/worktrees\/([\s\S]*)/;
  const CLIMBS_OUT = /(?:^|\/)\.\.(?:\/|$)/;
  const GH_PR_CREATE = new RegExp(String.raw`^${GH_EXEC}\s+(?:${GH_REPO_OPT})*pr\s+(?:${GH_REPO_OPT})*(?:create|new)\b`);
  const GIT_PUSH_OPTIONS = new RegExp(String.raw`${GIT_START}\s+((?:${GIT_OPT_WITH_ARG}|-\S+\s+)*)push\b`);
  const NO_VERIFY = /(?:^|\s)--no-verify(?:\s|=|$)/;
  // The option carriers sit among git's own options, so they anchor as every git rule does.
  const GIT_HOOKS_PATH_OPTION = new RegExp(String.raw`${GIT_INVOCATION_PREFIX}(?:-c\s+|--config-env(?:=|\s+))${HOOKS_PATH_KEY}=`);
  const GIT_CONFIG = new RegExp(String.raw`${GIT_START}\s+((?:${GIT_OPT_WITH_ARG}|-\S+\s+)*)config(?=\s)(.*)$`);
  const HOOKS_PATH_WORD = new RegExp(String.raw`^${HOOKS_PATH_KEY}$`);
  const CONFIG_READ_MODE = /^(?:--get|--get-all|--get-regexp|get)$/;
  const REDIRECTION = /\s(?:\d*[<>]{1,2}|&>>?)(?:&\d+|\s*\S+)/g;
  // An operator ends the word before it with or without a blank, and takes its target with it. A
  // file-descriptor digit run is the operator's only after a blank; glued digits are the word's.
  // Only the config rule reads the glued form: widening `REDIRECTION` would let through a
  // `git switch main>/dev/null` the root-checkout rule refuses today. A backslash takes the next
  // character into the word, a blank included, so a target or a value that holds an escaped blank
  // stays one word and a `#` after that blank starts no comment.
  const CONFIG_WORD = String.raw`(?:\\.|\S)+`;
  const CONFIG_REDIRECTION = new RegExp(String.raw`(?:\s\d+)?(?:[<>]{1,2}|&>>?)\s*${CONFIG_WORD}`, 'g');
  const CONFIG_PLAIN = String.raw`(?!-)[\w./:@+,-]+`;
  const CONFIG_OPTION = String.raw`--(?:global|system|local|worktree|get|get-all|add|replace-all|unset|unset-all|all|fixed-value)|--(?:file|type|default|value)=[\w./:@+,-]*|(?:-f|--file|--type|--default|--value)[ \t]+${CONFIG_PLAIN}`;
  // Reads the command's own key when the whole text after `config` is plain words, listed options
  // and trailing plain redirections. An unread command is judged by the older rule, never exempted.
  const CONFIG_KEY_READ = new RegExp(String.raw`^[ \t]+(?:(?:set|unset|get)[ \t]+)?(?:(?:${CONFIG_OPTION})[ \t]+)*((?!-)[\w-]+\.[\w.-]+)(?:[ \t]+${CONFIG_PLAIN})*(?:(?:[ \t]+\d)?[ \t]*(?:>>?|<)[ \t]*${CONFIG_PLAIN})*(?:[ \t]+#)?[ \t]*$`);
  // What `git config` with `args` writes to the hooks path: 'rewrite' for another value or an unset, 'arm' for the
  // arming step, and '' for a read or another setting.
  const hooksPathWrite = (args) => {
    const written = args.replace(CONFIG_REDIRECTION, ' ').match(new RegExp(CONFIG_WORD, 'g')) ?? [];
    const comment = written.findIndex((word) => word.startsWith('#'));
    const words = comment === -1 ? written : written.slice(0, comment);
    const at = words.findIndex((word) => HOOKS_PATH_WORD.test(word));
    const key = CONFIG_KEY_READ.exec(args)?.[1];
    if (at === -1 || (key !== undefined && !HOOKS_PATH_WORD.test(key))) return '';
    // Git takes a unique prefix of a long option; anything shorter than `--unset` is ambiguous.
    const unset = words.some((word) => word === 'unset' || (word.startsWith('--unset') && '--unset-all'.startsWith(word)));
    if (unset || (at + 1 < words.length && words[at + 1] !== '.githooks')) return 'rewrite';
    // After a read mode git takes `.githooks` as a value-pattern and writes nothing.
    const read = words.slice(0, at).some((word) => CONFIG_READ_MODE.test(word));
    return at + 1 < words.length && !read ? 'arm' : '';
  };
  // Whether the arming step, with git's own `options`, runs in an enrolled project checkout from any directory the walk
  // holds; a target the walk cannot resolve, and an invocation with --git-dir or --work-tree, are not judged.
  const armsEnrolledCheckout = (options) => {
    if (/(?:^|\s)--(?:git-dir|work-tree)(?:=|\s)/.test(options)) return false;
    const hops = [...options.matchAll(/(?:^|\s)-C\s+(\S+)/g)].map((hop) => hop[1]);
    return dirs.some((dir) => {
      const at = hops.reduce(relocate, dir);
      return at !== null && enrolledCheckout(at);
    });
  };
  // A worktree invocation is judged on its words after `add` or `remove`. Any `..` step after the
  // job worktrees folder is refused, since the text cannot show where it lands.
  const worktreeReason = (s, plain) => {
    const invocation = GIT_WORKTREE.exec(s);
    if (!invocation) return '';
    // The words are read unquoted, since `git worktree add .claude/worktrees/*` runs unprompted (AGENTS.md guarantee 1).
    const [, subcommand, args] = GIT_WORKTREE.exec(plain) ?? invocation;
    const words = args.trim().split(/\s+/);
    const forced = words.some((word) => WORKTREE_FORCE.test(word));
    if (subcommand === 'remove') {
      return forced ? "git worktree remove --force deletes the worktree's uncommitted and untracked changes, and given twice a locked worktree: commit what it holds or discard it on purpose, unlock it if it is locked, then remove it without --force" : '';
    }
    if (homeCodex?.refusal) return homeCodexRefusal(homeCodex, 'a caller at the restricted floor adds no worktree (AGENTS.md guarantee 1)');
    if (words.some((word) => WORKTREE_RESET.test(word))) {
      return "git worktree add -B resets the branch to the start point when it already exists, dropping the commits only it held: create a new branch with -b instead";
    }
    if (forced) {
      return "git worktree add --force overrides git's refusal to check out a branch another worktree holds or to reuse the path of a missing or locked worktree: free the branch or the path first (git worktree list, git worktree prune), or choose a new one";
    }
    if (words.some((word) => CLIMBS_OUT.test(UNDER_WORKTREES.exec(word)?.[1] ?? ''))) {
      return "git worktree add: a path under .claude/worktrees/ that holds `..` can climb back out of that folder: write it as .claude/worktrees/<name> with no `..`";
    }
    return '';
  };
  // A pre-approved run session publishes from the one directory a `cd` or `-C` leaves it in, which the guard must
  // resolve, and through gh only where it acts on origin. A Herdr job names the pull request it readies or merges, and
  // pins a merge to its full head. These refusals read nothing; publishCheck then reads the branch, origin and, for a
  // ready, a merge or a push to main, the card and the reviewed head.
  // The one directory a publish segment `s` runs in, as `{ cwd }`, or why none resolves, as `{ why }`: a home form's is
  // the one home job worktree it names, on the session's card where it is bound to one; any other's is where the walk's
  // `cd` and a push's `-C` leave it.
  const publishDirectory = (s, home) => {
    if (home) {
      const card = preApproved?.boundCard ?? preApproved?.codexHerdr?.card ?? preApproved?.appJob?.card;
      const entries = card === undefined ? home.matches : home.matches.filter((entry) => entry.branch === `refs/heads/job/${card}`);
      if (entries.length !== 1) return { why: 'publishes in another repository only from exactly one home job worktree with that origin' };
      return { cwd: entries[0].path };
    }
    if (!checkout?.cwd) return { why: 'publishes nothing without its working directory' };
    const hops = [...(GIT_PUSH_OPTIONS.exec(s)?.[1] ?? '').matchAll(/(?:^|\s)-C\s+(\S+)/g)].map((hop) => hop[1]);
    const at = [...new Set(dirs.map((dir) => hops.reduce(relocate, dir)))];
    if (/(?:^|\s)--(?:git-dir|work-tree)(?:=|\s)/.test(s) || at.length !== 1 || at[0] === null) {
      return { why: 'publishes only from one working directory the guard can resolve' };
    }
    return { cwd: at[0] };
  };
  const boundedReason = (s, raw, plainRaw, home) => {
    const refuse = (why) => `a pre-approved run session ${why}`;
    const kind = GIT_PUSH.test(s) ? 'push' : GH_PR_CREATE.test(s) ? 'create' : GH_PR_READY.test(raw) ? 'ready' : 'merge';
    // Git for Windows reads an environment variable name in any letter case.
    const named = /\b(?:GH_REPO|GH_HOST|GIT_DIR|GIT_WORK_TREE)\b/i.exec(sanitized)?.[0];
    if (named) return refuse(`publishes nothing from a command naming ${named}, which can point git or gh away from origin`);
    if (!home && kind !== 'push' && /(?:^|\s)(?:-R|--repo\b)/.test(raw)) return refuse('publishes nothing with -R or --repo, which points gh away from origin');
    const place = publishDirectory(s, home);
    if (place.why !== undefined) return refuse(place.why);
    const { cwd } = place;
    let pinnedPull;
    const options = kind === 'ready' || kind === 'merge' ? pullOptions(raw, plainRaw) : undefined;
    const undo = kind === 'ready' && options?.undo === true;
    if (herdrJob && kind !== 'push' && kind !== 'create' && !undo) {
      const number = options?.targets.find((word) => /^[1-9]\d*$/.test(word));
      const head = options?.pins.at(-1);
      if (kind === 'merge' && (!number || !head)) {
        return refuse('merges only with `--match-head-commit <full head>` and the pull request number, so GitHub merges the checked head');
      }
      if (!number) return refuse('marks ready only with the pull request number');
      pinnedPull = kind === 'merge' ? { number, head } : { number };
    }
    const pinnedSource = kind === 'push' && codexHerdr && cmd === raw ? PINNED_PUSH.exec(cmd)?.[1] : undefined;
    return publishCheck(kind, raw, { ...preApproved, pinnedPull, pinnedSource, undo, cwd, repository: home?.repository });
  };
  // A whole home form with no command or inherited override gives { repository, matches },
  // the home job worktrees whose origin is the named repository in any letter case and, for a merge, whose HEAD is its
  // pin, or, for a draft, whose branch is the job/<n> it names; any other segment gives undefined and reads no worktree.
  // The draft binds gh to one home job's repository and card (AGENTS.md guarantee 1). Known limit: an agent that
  // deliberately fakes a worktree can pass, as with every accident-catcher.
  const homeWorktrees = (raw) => {
    const merge = HOME_MERGE.exec(raw);
    const ready = merge ? null : HOME_READY.exec(raw);
    const create = merge || ready ? null : HOME_CREATE.exec(raw);
    const form = merge ?? ready ?? create;
    if (!form || /\b(?:GH_REPO|GH_HOST)\b/i.test(sanitized) || publicationOverride(env, preApproved)) return undefined;
    const repository = merge ? merge[2] : form[1];
    const matches = homeJobs().filter((entry) => entry.repository.toLowerCase() === repository.toLowerCase()
      && (!merge || entry.head === merge[1]) && (!create || entry.branch === `refs/heads/job/${create[2]}`));
    return { repository, matches };
  };
  // The unprompted `gh pr ready *` and merge entries make "no ready or merge in another repository" a boundary (AGENTS.md
  // guarantee 1): a -R, --repo or URL after the subcommand, or a GH_REPO or GH_HOST in the command, aims gh elsewhere,
  // except a home form naming a home job worktree's origin and, for a merge, its HEAD. A -R before `pr` falls outside
  // those entries and meets the permission prompt.
  const otherRepositoryReason = (raw, plainRaw, home) => {
    const pattern = GH_PR_MERGE.test(raw) ? GH_PR_MERGE : GH_PR_READY.test(raw) ? GH_PR_READY : null;
    if (!pattern) return '';
    if (home) return home.matches.length > 0 ? '' : REASON_HOME_JOB;
    const invocation = pattern.exec(plainRaw);
    const after = invocation ? plainRaw.slice(invocation.index + invocation[0].length) : '';
    const named = /\b(?:GH_REPO|GH_HOST)\b/i.test(sanitized);
    if (!named && !/(?:^|\s)(?:-R|--repo\b|[a-z]+:\/\/)/i.test(after)) return '';
    const unpinned = !named && pattern === GH_PR_MERGE && /(?:^|\s)--repo\s/.test(after) && !/(?:^|\s)--match-head-commit\b/.test(after);
    return unpinned ? REASON_HOME_PIN : REASON_OTHER_REPOSITORY;
  };
  // The words of a ready or merge segment past its subcommand as gh reads them, from `plainRaw`, the segment with plain
  // words unquoted, past its redirections, or undefined where no invocation reads there: a value-taking flag's value is
  // its text, never a target, a pin or --undo; `pins` holds each --match-head-commit value in order, and `undo` is the
  // last --undo, true bare or with an `=` value gh reads as true, as gh's boolean flags keep the last value.
  const pullOptions = (raw, plainRaw) => {
    const invocation = (GH_PR_MERGE.test(raw) ? GH_PR_MERGE : GH_PR_READY).exec(plainRaw);
    if (!invocation) return undefined;
    const words = plainRaw.slice(invocation.index + invocation[0].length).replace(REDIRECTION, ' ').trim().split(/\s+/).filter(Boolean);
    const targets = [];
    const pins = [];
    let undo = false;
    for (let at = 0; at < words.length; at += 1) {
      const word = words[at];
      if (PULL_VALUE_FLAGS.includes(word)) {
        if (word === '--match-head-commit') pins.push(words[at + 1]);
        at += 1;
      } else if (word.startsWith('--match-head-commit=')) {
        pins.push(word.slice('--match-head-commit='.length));
      } else if (word === '--undo' || word.startsWith('--undo=')) {
        undo = !BOOLEAN_FALSE.includes(word.slice('--undo='.length));
      } else if (!word.startsWith('-')) {
        targets.push(word);
      }
    }
    return { targets, pins, undo };
  };
  // The settings hold on a ready (not --undo) or merge outside a Herdr job, whose publishCheck judges it at its verified
  // HEAD.
  const settingsHoldReason = (s, raw, plainRaw, home) => {
    const merge = GH_PR_MERGE.test(raw);
    if (herdrJob || (!merge && !GH_PR_READY.test(raw))) return '';
    const refuse = (why) => `gh pr ready and gh pr merge are judged for a settings change past Tier 2 where they run, and this one ${why}`;
    const options = pullOptions(raw, plainRaw);
    if (!options) return refuse('names a pull request the guard cannot read');
    const { targets, pins, undo } = options;
    if (!merge && undo) return '';
    if (targets.length > 1) return refuse(`names more than one pull request: ${targets.join(' ')}`);
    // Every home job worktree a home form matched has its origin, and so its fetched main; otherRepositoryReason has
    // refused one that matched none.
    const place = home ? { cwd: home.matches[0].path } : publishDirectory(s, home);
    if (place.why !== undefined) return refuse(place.why);
    try {
      const runners = publicationRunners({ cwd: place.cwd, env, git: publication.git, exec: publication.exec, repository: home?.repository });
      return pullSettingsRefusal({ kind: merge ? 'merge' : 'ready', selector: targets[0], pin: pins.at(-1), ...runners });
    } catch (error) {
      return refuse(`cannot read it: ${/** @type {Error} */ (error).message}`);
    }
  };
  const ruleReason = (s, raw, plain, plainRaw) => {
    const publishes = GIT_PUSH.test(s) || GH_PR_CREATE.test(s) || GH_PR_MERGE.test(raw) || GH_PR_READY.test(raw);
    if (runMarkUnreadable && publishes) {
      return `a desktop app session whose run mark cannot be read publishes nothing: ${runMarkUnreadable}`;
    }
    if (GIT_COMMIT.test(s) && NO_VERIFY.test(s)) {
      return "git commit --no-verify skips the pre-commit gates";
    }
    if (GIT_PUSH.test(s) && NO_VERIFY.test(s)) {
      return "git push --no-verify skips the lint pre-push gate";
    }
    if (GIT_HOOKS_PATH_OPTION.test(s)) {
      return "a core.hooksPath override skips the pre-commit and pre-push gates";
    }
    const config = GIT_CONFIG.exec(s);
    const hooksPath = config ? hooksPathWrite(config[2]) : '';
    if (hooksPath === 'rewrite') {
      return "git config core.hooksPath: only the arming step `git config core.hooksPath .githooks` and a read that ends at the key are allowed; another value or an unset skips the pre-commit and pre-push gates, and git can store a word after the key as the value even when it looks like an option, so put options before the key";
    }
    if (hooksPath === 'arm' && armsEnrolledCheckout(/** @type {RegExpExecArray} */ (config)[1])) return REASON_ENROLLED_HOOKS;
    if (GIT_PUSH.test(s) && /(?:^|\s)(?:--force(?!-with-lease)|-f)(?:\s|$)/.test(s)) {
      return "git push --force is unsafe (use --force-with-lease for a rebase)";
    }
    if (GIT_FILTER_BRANCH.test(s)) {
      return "git filter-branch rewrites history";
    }
    if (GH_PR_MERGE.test(raw) && ADMIN.test(plainRaw)) return REASON_ADMIN;
    if (GH_PR_MERGE.test(raw) && (pullOptions(raw, plainRaw)?.pins.length ?? 0) > 1) return REASON_PINS;
    const home = homeWorktrees(raw);
    // A publish meets every rule above before the run session's own refusals.
    return worktreeReason(s, plain) || (preApproved && publishes ? boundedReason(s, raw, plainRaw, home) : '') || otherRepositoryReason(raw, plainRaw, home)
      || (publishes ? runUnavailable : '') || settingsHoldReason(s, raw, plainRaw, home);
  };
  // Integration-checkout rule. The root checkout (the main working tree, never a linked worktree)
  // stays on main and nothing is branched, switched, or committed there: two sessions sharing it
  // collided twice while prose alone said so. Where a command runs is a fact only the hook can ask
  // git for, so it passes `checkout` and any caller passing nothing is not judged. The walk carries a
  // SET of candidate directories across segments, and refuses branch work if any of them is the
  // root: a `cd` chained with `&&` replaces the set (a failed cd stops the chain), one chained with
  // `;`, a newline, or `||` adds to it (a failed cd leaves the shell where it was and the chain runs
  // on), and one behind `|` moves nothing (a pipeline subshell). `git -C <path>` moves one
  // invocation. So `cd <worktree> && git commit` from the root stays allowed, `cd <root> && git
  // commit` from a worktree is refused, and `cd <gone>; git commit` from the root is refused too.
  // Branch work is commit, checkout, switch, a `git branch` that names a branch without deleting
  // or listing, and the other writers of commits onto the current branch: merge (a fast-forward-only
  // merge is the pull's own shape and stays allowed), cherry-pick, revert, rebase, am. The lone
  // switch allowed is to `main`, the only branch the root may hold, which is how closeout and the
  // sweep restore it; `-q`, `--no-guess`, the other read-only switch options, and a redirection
  // around it are decoration, and any other option (`-b`, `--detach`, `--`, …) is not.
  // Fail-OPEN residuals, named: a target the guard cannot resolve (`cd` alone, `cd -`, `~`, a
  // variable, a blanked span) is an unknown candidate the walk cannot judge, though the known ones
  // beside it still are, and --git-dir/--work-tree on the invocation makes the invocation unknown;
  // `pushd` and a backslash-escaped space in a path are not modelled. On Windows a path is read as Git
  // Bash reads it, the shell Claude Code's Bash tool runs there: `/c/...` is drive C:, and any other
  // single-slash rooted path is an unresolved target, since Git Bash maps it to a folder the walk
  // cannot name (its install folder, or the user's temp folder for `/tmp`). PowerShell reads a rooted
  // path against the current drive instead; no PowerShell command reaches the guard yet, and the Codex
  // hook would hand one the same win32 context, so #1471 and #1480 own reading it as PowerShell does.
  // Fail-CLOSED residuals: a parenthesised `(cd x && …)` never relocates, because nothing would
  // restore the directory when the subshell closes, so the whole command is judged where it started;
  // `cd x || exit 1; git commit` keeps the old directory as a candidate although the exit would have
  // taken it, and so does `cd <root>; cd <worktree>; git commit`, because a `;`-chained cd is never
  // known to have succeeded. All are visible and recoverable: chain with `&&`.
  // The one exception: commit, branch and switch pass in the root checkout of a repository Fabraik does
  // not manage, as `checkout.isUnmanaged` answers.
  const CD_SEGMENT = /^cd(?:\s+(\S+))?(?:\s|$)/;
  const GIT_BRANCH_WORK = new RegExp(String.raw`${GIT_START}\s+((?:${GIT_OPT_WITH_ARG}|-\S+\s+)*)(commit|checkout|switch|branch|merge|cherry-pick|revert|rebase|am|pull|reset|clean)(?=\s|$)(.*)$`);
  // Free in the root checkout of a repository Fabraik does not manage, unless a variable assignment or `env` stands before
  // git, which could point it at another one. A `checkout` without isUnmanaged frees nothing.
  const UNMANAGED_ROOT_WORK = ['commit', 'branch', 'switch'];
  const PREFIXED = new RegExp(String.raw`^(?:\w+=|${EXEC_PATH}${ci('env')}\s)`);
  const onWindows = checkout?.platform === 'win32';
  const { isAbsolute, resolve, sep } = onWindows ? win32 : posix;
  const relocate = (from, target) => {
    if (target === undefined) return null;
    const planted = /^␀(\d+)␀$/.exec(target);
    let path = planted ? quotedPaths[Number(planted[1])] : target;
    if (onWindows) {
      const drive = /^\/([A-Za-z])(?=\/|$)/.exec(path);
      if (drive) path = `${drive[1].toUpperCase()}:\\${path.slice(2)}`;
      else if (/^\/(?!\/)/.test(path)) return null;
    }
    if (/^[-~]|[$`]/.test(path) || (from === null && !isAbsolute(path))) return null;
    return resolve(from ?? '', path);
  };
  const isBranchWork = (subcommand, args) => {
    // Pulls, resets and cleans are refused only at the restricted floor, which counts every subcommand but `branch`.
    if (subcommand === 'pull' || subcommand === 'reset' || subcommand === 'clean') return false;
    const tokens = args.trim().split(/\s+/).filter(Boolean);
    if (subcommand === 'branch') {
      // A revision-taking listing option (`--merged main`, `--contains <sha>`, `--list 'job/*'`) is
      // a read; only a bare branch name with none of those, and no delete flag, creates or renames.
      return tokens.some((token) => !token.startsWith('-'))
        && !tokens.some((token) => /^(?:-[A-Za-z]*[dD][A-Za-z]*|--delete|-l|--list|--merged|--no-merged|--contains|--no-contains|--points-at)$/.test(token));
    }
    // Backing out of a merge state (`--abort`/`--quit`) is recovery, not branch work, and the
    // allowed `git pull` is how the root gets into one.
    if (tokens.some((token) => token === '--abort' || token === '--quit')) return false;
    if (subcommand === 'merge') return !tokens.includes('--ff-only');
    if (subcommand !== 'checkout' && subcommand !== 'switch') return true;
    const words = args.replace(REDIRECTION, '').trim().split(/\s+/).filter(Boolean);
    const positional = words.filter((token) => !token.startsWith('-'));
    const options = words.filter((token) => token.startsWith('-'));
    return positional.join(' ') !== 'main'
      || !options.every((token) => /^(?:-q|--quiet|--guess|--no-guess|--progress|--no-progress|--ignore-other-worktrees|--no-ignore-other-worktrees|--recurse-submodules|--no-recurse-submodules)$/.test(token));
  };
  // At the restricted floor every branch-work invocation counts, pulls, resets and every clean (a dry run included)
  // among them, except a `git branch` read carrying no delete, rename, copy or upstream option, alone, in a short-option
  // cluster or in its `=` form. Only the value word after a space-separated `--format` or `--sort` is no branch name,
  // since a bare `--column` takes no value.
  const isFloorBranchWork = (subcommand, args) => {
    if (subcommand !== 'branch') return true;
    const kept = args.replace(/(^|\s)--(?:format|sort)\s+\S+/g, '$1');
    return isBranchWork(subcommand, kept)
      || kept.trim().split(/\s+/).some((token) => /^(?:-[A-Za-z]*[dDmMcCu][A-Za-z]*|--delete|--move|--copy|--set-upstream-to(?:=.*)?|--unset-upstream)$/.test(token));
  };
  let dirs = [checkout?.cwd ?? null];
  // A home's Codex job does branch work only where every directory the walk holds lies inside its bound worktree; an
  // unresolved directory, --git-dir or --work-tree, or a job without that worktree refuses.
  // A symlinked directory is judged by its spelling, a known limit of this accident-catcher.
  const insideBound = (dir) => dir !== null && (dir === homeCodex?.worktree || dir.startsWith(`${homeCodex?.worktree}${sep}`));
  const rootCheckoutReason = (s, raw) => {
    const invocation = checkout || homeCodex ? GIT_BRANCH_WORK.exec(s) : null;
    if (!invocation) return '';
    const [, options, subcommand, args] = invocation;
    if (!(homeCodex?.refusal ? isFloorBranchWork : isBranchWork)(subcommand, args)) return '';
    const unknown = /(?:^|\s)--(?:git-dir|work-tree)(?:=|\s)/.test(options);
    const hops = [...options.matchAll(/(?:^|\s)-C\s+(\S+)/g)].map((hop) => hop[1]);
    const at = dirs.map((dir) => hops.reduce(relocate, dir));
    if (homeCodex && (unknown || !homeCodex.worktree || !at.every(insideBound))) return homeCodexRefusal(homeCodex, REASON_HOME_CODEX_WORKTREE);
    if (unknown || !checkout) return '';
    const freed = UNMANAGED_ROOT_WORK.includes(subcommand) && !PREFIXED.test(raw);
    if (!at.some((dir) => dir !== null && checkout.isRootCheckout(dir) && !(freed && checkout.isUnmanaged?.(dir)))) return '';
    return `git ${subcommand} in the integration checkout: the root stays on main and nothing is branched, switched, or committed there — open a job checkout with git worktree add and run it from there`;
  };
  // The separator AFTER each segment is kept: the integration-checkout walk needs to know whether a
  // `cd` that fails would stop the chain (`&&`) or let it run on where it was (`;`, a newline, `||`),
  // or ran in a pipeline subshell that moved nothing (`|`). First match wins.
  const parts = sanitized.split(/(\|\||&&|[;\n|])/);
  const plainParts = plainText.split(/(\|\||&&|[;\n|])/);
  for (let index = 0; index < parts.length; index += 2) {
    const raw = parts[index].trim();
    const s = raw.replace(/^(?:\w+=\S*\s+)+/, '');
    const plainRaw = (plainParts[index] ?? '').trim();
    const plain = plainRaw.replace(/^(?:\w+=\S*\s+)+/, '');
    const after = parts[index + 1] ?? '';
    const relocation = CD_SEGMENT.exec(s);
    if (relocation && after !== '|') {
      const moved = dirs.map((dir) => relocate(dir, relocation[1]));
      dirs = [...new Set(after === '&&' ? moved : [...dirs, ...moved])];
    }
    const hit = rootCheckoutReason(s, raw) || ruleReason(s, raw, plain, plainRaw);
    if (hit) return hit;
    if (isEnrolledHomeRoot && PROJECT_TOOL.test(plain.replace(RUN_LOG, ''))
        && dirs.some((dir) => dir !== null && isEnrolledHomeRoot(dir))) {
      return 'project tools can leave stray files in the Home root checkout and block Home updates. Run this command inside your disposable job worktree';
    }
  }
  return '';
}

// Cleanup-specific automatic permission recognizes raw literal syntax only. Unsupported shell
// forms receive no grant; a direct job-local call is refused before any editable helper loads.
export function cleanupPermission(command, trustedCheckout) {
  if (typeof command !== 'string' || !/^[ \t]*node[ \t]+scripts\/closeout-cleanup\.mjs(?=[ \t]|$)/.test(command)) return undefined;
  if (trustedCheckout !== true) return 'deny';
  if (/^[ \t]*node[ \t]+scripts\/closeout-cleanup\.mjs(?:[ \t]+[A-Za-z0-9_./:@,+%=-]+)*[ \t]*$/.test(command)) return 'allow';
  return undefined;
}
