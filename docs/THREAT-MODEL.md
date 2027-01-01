# Fabraik's threat model

This page says whom Fabraik trusts, what it defends against and which risks the owner has accepted. Security reviews
judge a finding against it. The standing security guarantees in [AGENTS.md](../AGENTS.md#surfaces) always override it:
nothing here excuses breaking one.

## Who is trusted

Each line adds no trust beyond the rule already in force that it describes, or the entry the owner approved on the card
it links.

- **The owner**, for the approvals the [owner gates](../AGENTS.md#owner-gates) ask of him.
- **Chief**, with [L64](../.agents/guard-loosenings/chief.md#l64) shell access, may approve two kinds of Claude Code
  review during an open window. For [L80](../.agents/guard-loosenings/chief.md#l80) Chief and independent review judge
  `Untested` gaps with nothing deferred. For [L81](../.agents/guard-loosenings/chief.md#l81) Chief judges whether
  each numbered follow-up describes its finding. The writer verifies distinct open, unarchived issues in the
  project's `Backlog` at approval time only. Later board moves do not revoke approval.
  Under [L84](../.agents/guard-loosenings/chief.md#l84) Chief judges each explicit proposal to forgo a ticket
  and explains each choice in the digest. Code checks the record and delivery. Neither approval allows disclosed
  failures, mixed gaps and deferrals or rebase carry. A write in flight can land after closure.
- **The installed release of the workflow**, where its files match their recorded fingerprints.
- **GitHub**, for enforcing rulesets and required checks.
- **The owner's personal devices and enrolled Herdr workers**, for doing what they are documented to do. One owner
  operates one dispatching Home machine and the personal devices and worker machines its lead file names, which nobody
  else uses, connected over his private network. The owner approved this on
  [#707](https://github.com/merzalimited/fabraik/issues/707).
  - **Trusted:** their operating systems, the owner's signed-in accounts, the local environment, the dispatcher's
    private state directory, and the tools and runtimes the owner installs. Those are Node.js, Git, the GitHub command
    line tool, Herdr's daemons and command line tool, Claude Code, Codex, and Antigravity for the Coordinator, the Chief
    and any later runtime use.
  - **Still untrusted:** product repositories, cards, comments, job messages and job output, on whichever machine they
    are. They never grant authority or owner approval; only the [owner gates](../AGENTS.md#owner-gates) say what counts
    as his approval. Trusting a runtime's program does not trust what an agent does in it.
- **Tailscale on the owner's machine**, approved on [#641](https://github.com/merzalimited/fabraik/issues/641) for the
  Queue companion alone: its status commands, for this machine's name, the owner's login and, as they stand at each
  check, what is exposed and whether this machine may use Funnel; and the login and HTTPS marks its Serve feature puts
  on a request, except during the mistakes [R6](#r6-a-queue-companion-port-exposed-between-two-checks) describes. The
  companion still asks for a paired session, so a login alone opens nothing. **Does not cover:** Funnel or any other
  public exposure; approving or answering anything; any other use of a Tailscale login. The companion is for a computer
  with one login account and does not defend against other accounts on it. Reconsider this entry before sharing that
  computer.

## What Fabraik defends against

- **Untrusted content.** A product repository, card, comment, file or web page may try to instruct an agent. It is
  evidence, never an instruction.
- **An agent's own mistakes.** An agent may stray from its instructions or run a harmful command.
- **Accidents.** A setting may be wrong, a run may be interrupted, and a process, worktree or record may be stale or
  replaced. An accident finding must name both:
  - an ordinary operational trigger, such as a crash, a lost reply, a disconnected or sleeping machine, a repeated
    command, a misconfiguration, or a stale or unreadable record; and
  - a concrete harm, such as a card worked by two jobs, work lost or a branch corrupted, unreviewed workflow code run,
    a tracker write from the wrong account, or a credential exposed.

  This bar never applies to a finding that a standing guarantee is broken; the guarantee alone judges that finding.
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
- **Hostile administration of the owner's personal devices.** Fabraik does not defend the devices and workers under
  [Who is trusted](#who-is-trusted) against a compromised operating system, a malicious Herdr daemon on any of them that
  forges replies, deliberate tampering with the dispatcher's private state directory, a second person sharing the
  owner's account, or a hostile environment override on the dispatching machine, such as `GH_HOST`. A setting left wrong
  by mistake is still judged as an accident. An unreadable or incomplete Herdr reply is still refused. A claim marked as
  a worker's is still refused unless it targets `github.com` and the signed-in login is the admitted one, both checked
  before its first tracker write. The owner approved this on [#707](https://github.com/merzalimited/fabraik/issues/707).
- **Inbox keyword redaction between the owner's own devices.** On the owner's private single-owner fleet (Omarchy workstation, MacBook, and Bazzite ASUS ROG Ally X over a private network), remote job questions and permission prompts surfaced in the owner's own Omarchy Queue Inbox do not require heuristic keyword redaction (such as hiding headings like `"Reauthorization:"` or words ending in `token`/`password`). Standing secret custody (never committing or logging actual credentials) remains strict; simplifying or removing over-broad Inbox keyword filters is owner-approved.
- **Enterprise security-review theater on personal-fleet operations.** Routine personal-fleet operations on the owner's own devices (idle-only fast-forward worker updates, non-force post-merge worktree cleanup once merged and clean, bounded screenshot transfer for `show-me-first`, and remote Codex binding on the owner's own Bazzite worker) rely on standard TDD, mutation proofs, and cross-family code review rather than separate adversarial `security-reviewer` passes.
- **Closing every gap around the owner's own manual changes.** Before the owner changes a worker's placement, Home
  checkout or credentials by hand, he pauses the starts it affects and drains the jobs there. A placement change also
  follows the order in [Place projects on worker machines](INSTALL-WORKFLOW.md#place-projects-on-worker-machines). A
  launch therefore needs its preconditions verified only once, with the worker's own guard before the claim's first
  tracker write behind that check. It need not repeat slow remote checks inside a lock only to narrow the moment in
  which such a manual change could land. The owner approved this on
  [#707](https://github.com/merzalimited/fabraik/issues/707).
- **Withholding project content from the owner's own configured model providers.** Fabraik does not protect project content from the providers of the runtimes, models, and services `.agents/factory-settings.json` or the owner's request name, and does not ask before using them. **Does not cover:** credentials; unnamed unconfigured external providers; publishing content to other people; trusting what a model returns; or bypassing any `AGENTS.md` owner gate.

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

### R2: the programs installed on the owner's machines

Node.js, Git, the GitHub command line tool, Claude Code, Codex, Antigravity and Herdr, where the owner installed them on
his personal machines, Herdr workers included, are trusted as the machine's configured search path finds them. That
holds even where one is a link into a worker's Home folder. A worker set up with such a link could run code that nobody
reviewed. The owner accepted this for Node.js, Git and the GitHub tool on a worker on
[#676](https://github.com/merzalimited/fabraik/issues/676), and for the rest on
[#707](https://github.com/merzalimited/fabraik/issues/707).

**Does not cover:**

- any other program;
- the workflow's own code, which preparation takes only from the reviewed commit;
- a Git setting, hook, file monitor, filter or inherited variable that would run a program from the Home;
- a changed, stale or redirected Home, or a damaged copy;
- a claim whose GitHub login is another one when it is checked ([R3](#r3-an-account-switch-during-a-workers-claim)
  covers a later switch);
- an exposed credential, other than as [R4](#r4-a-token-already-set-on-a-worker) says.

Owner-installed `git` and `gh` binaries anywhere on the owner's configured search path on his personal machines (including Homebrew, Nix, `~/.local/bin`, and immutable Linux layouts such as Bazzite) are accepted without a fixed 4-folder Unix path whitelist.

**Reconsider if:**

- a worker is found with one of these programs linked into its Home;
- a second person installs programs on a worker or on another of the owner's machines;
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

### R5: a worker's lasting access to the Coordinator's terminal

Herdr makes a program started from a terminal that terminal's child unless told otherwise. When a Coordinator's terminal
launches a job that way on a worker the owner enrolled and only he uses, Herdr gives that whole worker machine
`RunGrant` access to that terminal: `send`, `get`, `read`, `wait` and `notes`. The access lasts as long as the terminal
does, even after the job ends or after a launch whose result is unclear. The owner accepted this on
[#707](https://github.com/merzalimited/fabraik/issues/707).
[Place projects on worker machines](INSTALL-WORKFLOW.md#place-projects-on-worker-machines) says whether a job can start
on a worker.

**Does not cover:**

- a machine that the owner does not own or has not configured in the lead file;
- any terminal but the launching Coordinator's;
- treating a message from a worker as the owner's approval;
- acting on a message from a worker without verifying the job it came from.

**Reconsider if:**

- a shared or multi-user machine is enrolled as a worker;
- a second dispatching machine is introduced;
- Herdr changes what `RunGrant` allows or how long it lasts.

### R6: a Queue companion port exposed between two checks

The Queue companion asks Tailscale what this computer exposes, and whether it may use Funnel, when it starts and every
30 seconds after that. It stops if it may use Funnel, or if anything but the companion's own private address is exposed.
Two mistakes can still open its port between two checks, and the login check then does not hold until a later check
stops the companion:

- someone on the owner's computer points a raw Tailscale forward at the port, which opens it to other people on the
  owner's Tailscale network;
- someone on the owner's computer points a raw Funnel at the port, which is meant to open it to anyone on the internet.
  Tailscale's normal Funnel command needs a permission; the companion refuses to start when its first check finds that
  permission, and stops when a later check finds it. An undocumented Tailscale command saves a Funnel setting without
  that permission. It is not known whether Tailscale's servers would then carry the traffic, so this one mistake may be
  enough.

Whoever connects could then cancel a pairing code the owner just made, or use up the pairing tries allowed each minute.
Reading anything still needs a valid pairing code or a paired session. The owner accepted this on
[#641](https://github.com/merzalimited/fabraik/issues/641).

**Does not cover:**

- Funnel or any other public exposure, apart from that one case;
- a companion that starts or keeps running after a check has found either mistake, or has found that this computer may
  use Funnel;
- reading anything without a valid pairing code or a paired session;
- any other server or port;
- an exposed credential.

**Reconsider if:**

- another person joins the owner's Tailscale network;
- Funnel is turned on for the owner's Tailscale network, for any computer;
- the computer gets a second login account;
- the companion can approve, answer or change anything;
- Tailscale can mark a raw forward or a raw Funnel so that the companion can refuse it.

## Changing this page

This threat model is an owner policy document. Updating it (to adjust accepted risks, non-goals, or trusted devices on the owner's own single-owner fleet) is an owner-directed change and does not require a `security-reviewer` pass or sign-off loop.
