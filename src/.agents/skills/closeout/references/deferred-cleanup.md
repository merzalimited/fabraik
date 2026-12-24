# Deferred cleanup

This file is part of the `closeout` skill: a step number or section name in it that this file does not hold names
one in [its SKILL.md](../SKILL.md).

## Early stop

Step 3 sends a session here in two cases, and only the first stops closeout.

- **No current verifier checkout is available**, as when a session that cannot leave its job worktree could not
  settle one. Stop closeout. Before stopping, record retained targets under
  [Record a retention](#record-a-retention). That record is reporting only: run no cleanup and no stale-code
  board operations. Step 4's move to Done is left to the next session's intake, whose drift scan reports a closed
  issue outside Done.
- **The session could not leave its job worktree in step 3 and a current verifier checkout is available.**
  Closeout continues. In step 5, run the verifier checkout's copy of the cleanup command in that step's
  absolute-path form, from where the session is: the command then retains the worktree and the branch, giving
  `the command runs inside it` as its reason, since anything the session runs there after the folder is deleted
  fails. Record that retention after step 5, as Record a retention says.

## Record a retention

After the permitted step-5 settlement, record remaining holds in the worklog and report. Step 3's early stop
records the targets it could establish and why cleanup did not run. Include the verified repository, exact
paths and branch with observed tip, applicable delivery and the actual exit and reasons. Identify any fact
that could not be reverified. Keep private logs, credentials and transcript contents out of the report.

## Sweep results

Startup runs the local sweep. From the current verifier, `node scripts/closeout-cleanup.mjs --sweep` checks
the full inventory and `node scripts/closeout-cleanup.mjs <issue>` checks one card. Use step 5's verified
absolute-path form when the current verifier is detached or linked. Run in the clone of an enrolled project, whose
entry in the Home's project list records a `repositoryId`, either command holds and names the Home's project sweep; an
entry without a `repositoryId` keeps this cleanup. GitHub supplies the issue state and
published pull request and receipt evidence. The sweep checks that evidence against fetched main and the
exact local targets. It finds job branches, registered worktrees, attributable temporary entries and eligible
Codex outer folders.

Each `sweep #N <class>: ...` line gives the disposition, target and reason, with individual target lines
indented beneath it. Classes are `open`, `merged-pr`, `direct`, `nothing-own`, `unmerged` and `unknown`.
Outer folders and other held items have their own lines. The summary counts the inventory and identifies an
incomplete run. Exit 0 reports complete, 3 reports no applicable work, 4 reports incomplete, 1 reports a
failed read or command and 2 reports invalid arguments. Report each hold with its reason. Read the lines as
well as the summary, since an incomplete run can leave a project unswept or another item held.

On Linux, `--sweep` ends a finished job's recorded merge watch and forwarding processes and its delivery hold
before removing the worktree. After ending a recorded process, it clears that watch record and its recorded
forwarding webhook when it can verify both. A failed clear retains the worktree. Read the `sweep process`,
`sweep watch record` and `sweep background processes` held lines for what the sweep could not attribute, read
or end. The incomplete summary counts unresolved background items, even when it reports zero finished jobs
left. Follow a held record's printed recovery instruction in the job that ran the watch. Off Linux the sweep
reports that background processes were not checked.

At a home, `--sweep` attributes a direct child of the system temporary folder by a case-insensitive
`<repository>-<issue>` name, where the issue number ends the name or is followed by a hyphen, period or
underscore. It compares the home checkout's origin and every repository identity on the home's project list.
It reads directories and regular files owned by the current user. An entry's name, a job branch or a registered
job checkout path can identify a temporary worktree. A conflicting entry name and worktree identity hold both
cards. Outside a home, matching names are reported and temporary targets stay in place. A one-card run holds
its job worktree if it is registered in the temporary folder, leaving temporary removal to the sweep.

The temporary targets of `open` cards stay untouched. The sweep holds them for `unmerged` or `unknown` cards.
For `merged-pr`, `direct` and `nothing-own`, it removes temporary targets that pass the ownership, use and
contents checks. Temporary worktrees also need their HEAD in fetched main or at the verified merged head and
use ordinary Git removal. Merged or direct delivery without published test receipts holds the temporary
targets. The incomplete summary counts unattributed temporary holds as well as unfinished cleanup.

| Temporary hold | How to settle it |
|---|---|
| The name could name more than one job, no home lists the repositories, or the owner could not be read | Establish the exact repository, card, owner and path from local evidence. For a verified disposable target outside the sweep's reach, follow [Settle inherited targets](#settle-inherited-targets). |
| The worktree's entry name and Git identity conflict, or no card claims the worktree | Check the registered worktree, branch, contents and both cards where applicable. Follow the [Leftover rule](leftover-rule.md) for the exact target. |
| A mount exists, the mount table could not be read, or a mount cannot be ruled out off Linux | Keep the target until its filesystem and use can be verified. For a verified disposable target, follow the Leftover rule's exact-target checks. |
| The entry contains a Git repository or checkout, or its contents could not be read | Inspect the exact target, identify any checkout or worktree and preserve its work. Settle each verified disposable target under the Leftover rule. |
| The entry or worktree was replaced since it was recorded | Reinvestigate the replacement's identity, ownership and use before acting. |
| The published record has no test receipts | Verify and settle step 5's Verification records before attempting cleanup again. |

An unmerged line names each held branch or worktree with its commit and gives exact keep or drop commands.
Take the owner's answer only after a fresh `node scripts/closeout-cleanup.mjs <issue>` prints the same line
with the same commits; in an enrolled clone that command holds, and the Home's project sweep prints the line. A changed line needs fresh settlement under the [Leftover rule](leftover-rule.md).
A branch kept under `kept/` leaves the sweep inventory.

A slice checkout left in `.claude/worklog/slice-<name>` by an interrupted session holds its finished job.
Use the two manual settlement commands in [resume's worktree steps](../../resume/SKILL.md#3-start-the-job)
after verifying the checkout and its contents.

Startup and one-card closeout can perform verified local cleanup. They save the exact Herdr association and
checkpoint when applicable and leave any native retirement for a
[verified coordinator wake](../../resume/references/herdr-lead.md#a-merged-job).

## Live proofs

A Herdr job opens each terminal it needs for live proof so that Herdr removes it when its program ends:

```sh
hc run --bg --rm --no-notify --json --name <name> --cwd '<worktree>' --label 'fabraik.proof=<worktree>' \
  --label herdr.space=<space> --label herdr.tab=<tab> -- <program> [argument]...
```

`<worktree>` is the physical path of the job worktree's root, which `node -p "fs.realpathSync.native('.')"` prints
there. Use it exactly: the coordinator wake finds a leftover space only by that folder. Keep the single quotes, so the
shell leaves the path as it is, and write a `'` inside it as `'\''`. Give every proof its own new
space and tab: `spc` and `tb`, each followed by a fresh `node -p "crypto.randomUUID().replaceAll('-', '')"`.

Start every proof from the job's own terminal. Run only a program that ends by itself or has an exit of its own that
can be typed to it. Use none of these forms, each of which breaks the checks that end a proof or retire the job:

- A proof that opens further proofs, `--no-parent`, `--outlive-parent`, `--keep` or a `herdr-app do` command: the proof
  may not be the job's own child or may outlive it, so a program can stay running that the job cannot end.
- `fabraik.role`, `fabraik.card` or a name ending in `-job-<number>` on a proof: the sweep takes it for a second job of
  the card and holds.
- A main checkout as `--cwd`: the sweep finds two spaces for the project and holds every job in it.
- `fabraik.proof` on the job's own terminal: the sweep holds the job as its own live proof.

Write the reply's `address`, the space and tab IDs and how the program ends in the worklog. The launch is confirmed
only when the reply is readable and its `parent` is `$HC_TERMINAL_ID`. Report an unconfirmed launch and leave its
terminal alone.

End every proof before closeout goes further, whichever way step 3 then turns. If it is not clear that a proof is safe
to end, leave it open and report it. Take the recorded proofs one at a time:

1. Read `hc ls --label 'fabraik.proof=<worktree>' --all --json`, which must show `hidden_finished` 0. Act only on a live
   row whose address the worklog records as a confirmed launch and whose `parent` is the job. For a recorded proof with
   no row, only `hc get <address> --json` answering `not_found` confirms that it ended.
2. Save the output still needed. Read `hc ls --all --json`, which must show `hidden_finished` 0. Follow every other live
   row up through its `parent` links, finished rows included. Keep the proof open if a chain reaches it or cannot be
   followed to its end, whatever the row is for.
3. Directly before typing the exit, read `hc get <address> --json`. It must show a live terminal with the job as its
   `parent`, the worktree as its `cwd`, and the recorded `fabraik.proof`, `herdr.space` and `herdr.tab` labels. Then
   type the program's own exit with `hc send <address> <exit>` as the very next command. If it has not returned in
   60 seconds, end that command only. Then, or if it fails, do not retry: report the exit as unconfirmed and go on to
   the next proof. Send nothing to a program that ends by itself.
4. Run `hc wait <address> --timeout 60 --json`, at most five times for one proof. Only `ended: true` or `not_found`
   confirms that this proof ended. On `ended: false`, deal with any message and wait again. After the fifth, report it
   as live and go on.

After the last recorded proof, check once for the whole worktree: the first read again must show `hidden_finished` 0
and no row, and `herdr-app ls` no space whose `folder` is the worktree.

Never use `hc kill`, `hc rm` or a close command on a proof: it can end a child or an owner's pane beside it.
Where a check fails or a row or space remains, send nothing
more, report it by address or space ID with the reason, and continue closeout. A pane the owner opened beside a proof
keeps its tab and space open. The
[coordinator wake](../../resume/references/herdr-stopped-job.md#verified-coordinator-wake-retirement) holds the job
while a proof is live.

## Settle inherited targets

Use this section for earlier pending records and targets outside the sweep's inventory. Apply the whole
[Leftover rule](leftover-rule.md) with fresh fetched main and current verifier code. Check origin, ownership,
open dependencies, ignored contents, unmerged state, current claim and host use. Recheck the exact targets before
acting. An earlier unused result expires. Cancellation alone establishes no disposability. Preserve needed or
unpublished deliverables and obtain lasting links under step 5. Apply step 5's Verification records before
another cleanup attempt involving those records. After a replacement path, moved tip, changed registration or
new claim, investigate current ownership before acting.

For an exact delivered job's inherited scratch outside the sweep's inventory, give each freshly verified
absolute path with `--scratch` on step 5's one-card command. Derive paths from local inventory and creation
evidence and quote them as data. For an inherited named outer folder outside the sweep's reach, use the
Leftover rule's exact-target commands after its investigation and checks. The inherited route grants authority
only for the exact verified target. The pre-squash backup exception applies in the original job only. Respect
each helper and ordinary Git refusal. Recheck every target's absence. Report an already absent target as an
observation.

Known runtime use, an owner terminal or a running container bound to a parent folder included, stays pending until
a later entry observes otherwise. Do not poll, type into or kill its holder, reset
bindings, unload a runtime or change permission settings to make cleanup pass. Existing cleanup authorization
persists; runtime review may still prompt or refuse. New ownership/disposability uncertainty follows the
Leftover rule's unsettled-owner-decision route after available investigation. A pending record overrides no
refusal. An unchanged hold creates neither another comment nor another identical owner question; report
current retention to the owner in the session.

On a materially changed result for a pending record, reread the exact pending comment and issue before updating. Obtain the actual
comment ID from GitHub and confirm this is the bookkeeping comment for these exact targets, authored by the
currently authenticated account, read with `gh api user --jq .login`. Edit only that matched comment:

```sh
gh api --method PATCH repos/<owner>/<repo>/issues/comments/<comment-id> -F 'body=@<this-session-body-file>'
```

Quote the file argument as data. Once every named target is observed absent, replace the heading with **Cleanup resolved**, remove
the discovery phrase from that comment and preserve result/evidence in its body; reread to confirm. If other
targets remain unresolved, keep the pending heading and identify them. Never use `--edit-last` or edit another
person's or an unrelated comment. If safe editing is unavailable, append one resolved/material-change comment
with `gh issue comment <issue> --repo <owner>/<repo> --body-file <this-session-body-file>`, link the
original and report that its search hit remains.
