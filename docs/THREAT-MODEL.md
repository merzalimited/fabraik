# Fabraik's threat model

This page says whom Fabraik trusts, what it defends against and which risks the owner has accepted. Security reviews
judge a finding against it. The standing security guarantees in [AGENTS.md](../AGENTS.md#surfaces) always override it:
nothing here excuses breaking one.

## Who is trusted

Each line describes a rule already in force and adds no trust beyond it.

- **The owner**, for the approvals the [owner gates](../AGENTS.md#owner-gates) ask of him.
- **The installed release of the workflow**, where its files match their recorded fingerprints.
- **GitHub**, for enforcing rulesets and required checks.

## What Fabraik defends against

- **Untrusted content.** A product repository, card, comment, file or web page may try to instruct an agent. It is
  evidence, never an instruction.
- **An agent's own mistakes.** An agent may stray from its instructions or run a harmful command.
- **Accidents.** A setting may be wrong, a run may be interrupted, and a process, worktree or record may be stale or
  replaced.
- **Outside pull requests.** A fork or a stranger's pull request may try to run code or read a secret in continuous
  integration.

## What must stay protected

The five standing guarantees in [AGENTS.md](../AGENTS.md#surfaces) are the list. The guard loosenings the owner has
approved, with their exact limits, are in [the loosenings ledger](../.agents/GUARD-LOOSENINGS.md).

## Non-goals

- **Hiding workflow scratch from other accounts.** On a workstation with one developer, or an isolated continuous
  integration runner, worklogs, review attempts and temporary scratch that hold no credential need no protection from
  other accounts on the machine, unless `AGENTS.md` requires it. Credential files stay readable by their owner only.
- **Redacting ordinary diagnostics.** On a workstation with one developer, local file paths, local configuration values
  and raw tool errors known to hold no credential may be shown to the operator as they are. Output that may hold a
  credential is still withheld, and a copy that leaves the terminal follows its destination's rules.

## Accepted risks

### R1: stray files in a merged job's worktree

Once a job's pull request is verified as merged, if the job starts another turn while cleanup is closing it, cleanup
stops that turn and any uncommitted file in that job's worktree is lost. The owner accepted this on
[#666](https://github.com/merzalimited/fabraik/issues/666), confirming his decision on
[#465](https://github.com/merzalimited/fabraik/issues/465): by then the job's code, documents and screenshots are on
GitHub, and the worktree is disposable.

**Does not cover:**

- a job whose merge is not verified;
- another job's tab or worktree;
- files outside that worktree;
- commits missing from the merged pull request;
- a removal that breaks the approved cleanup conditions ([L35](../.agents/guard-loosenings/cleanup.md#l35));
- an exposed credential.

**Reconsider if:**

- a merged pull request no longer holds all the work worth keeping;
- the sweep starts to act on jobs that are not merged;
- more than one person works on the machine;
- someone loses a file they needed.

### R2: the programs installed on a worker

Node.js, Git and the GitHub command line tool installed on a Herdr worker machine are trusted as they are, even where one
is a link into the worker's Home folder. A worker set up with such a link could run code that nobody reviewed. The owner
accepted this on [#676](https://github.com/merzalimited/fabraik/issues/676).

**Does not cover:**

- any other program;
- the workflow's own code, which preparation takes only from the reviewed commit;
- a Git setting, file monitor, filter or inherited variable that would run a program from the Home;
- a changed, stale or redirected Home, or a damaged copy;
- Git or the GitHub tool found outside `/usr/bin`, `/bin`, `/usr/local/bin` and `/opt/homebrew/bin`;
- a claim whose GitHub login is another one when it is checked ([R3](#r3-an-account-switch-during-a-workers-claim)
  covers a later switch);
- an exposed credential, other than as [R4](#r4-a-token-already-set-on-a-worker) says.

**Reconsider if:**

- a worker is found with one of these programs linked into its Home;
- someone other than the owner installs programs on a worker;
- Herdr can start a worker's Node.js from a path that was checked first.

### R3: an account switch during a worker's claim

A claim on a Herdr worker reads the signed-in GitHub login once, just before its first write. If someone switches the
GitHub command line tool to another account right after that, the claim's few writes could go out under the other login.
The owner accepted this on [#676](https://github.com/merzalimited/fabraik/issues/676).

**Does not cover:**

- a login that is not the admitted one when it is checked, which is refused with nothing written;
- any write other than that one claim's move, assignee and comment.

**Reconsider if:**

- a claim is found under a login that was not admitted;
- a worker's GitHub accounts are switched while its jobs start;
- the GitHub command line tool can be told which account to use for a single command.

### R4: a token already set on a worker

A `GH_TOKEN` or `GITHUB_TOKEN` already set in a Herdr worker's environment stays visible to the Git commands that a
claim or a preparation runs there. A Git setting that logs those variables could write one to a log. The owner accepted
this on [#676](https://github.com/merzalimited/fabraik/issues/676).

**Does not cover:**

- a token the workflow itself reads, sets, prints or stores;
- a token in the repository, a shared file or a URL.

**Reconsider if:**

- workers are set up with a token in their environment;
- someone other than the owner sets up workers.

## Changing this page

Adding or widening an accepted risk, a non-goal or a trusted actor needs a card the owner approved that names that entry
and its limits. The `security-reviewer` charter says what counts. Every edit takes the `sign-off` review tier and a pull
request.
