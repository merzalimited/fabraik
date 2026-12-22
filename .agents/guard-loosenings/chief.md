# Guard loosenings: Chief and delegation

The exact boundaries of the approved guard loosenings in this subsystem, indexed in
[the ledger](../GUARD-LOOSENINGS.md). Each boundary is the owner's approval as written and grants only what it states.

## L64

PR / Card: #464

On card #464 the owner approved that the home's Chief may answer an ordinary single- or multi-tab job
checkpoint of a listed kind (`B plan`, `B repair`, `B test list`, `B doc align`, `B scope`) beside the exact `B extra pass`
template, where before it answered only three fixed templates. A Chief answer carries a rationale of 1 to 300 printable
characters, is recorded with every tab's options, choice and rationale within 2048 bytes, and takes one attempt for each ask
in a window; a job's ordinary decisions are capped at 10 per window, counted per question by repository and card, and the
one-extra-pass limit stays. The delegation boundary mechanically refuses to Chief every runtime permission or plan prompt,
every owner approval, marker and delivery option, and every mixed menu. The kind is a routing hint only. The meaning-level
doors (money, external accounts and repositories, releases and deploys, the owner's direction) rest on Chief's charter,
which refuses ambiguity, and on the job rule that a Chief answer never authorises a Class-A action; no word scanner reads
a question. Known limits: Chief is trusted with full local shell access and is fallible, and job-authored content is
untrusted; owner-only approval is a workflow guarantee within the supported delegation routes (`answer-menu`,
`delegate check` and the job's hook), not authenticated human identity, so Chief's shell rewriting the queue's files,
running an approval writer or answering outside those routes is not refused.

Guard test:

- `ANTI-REGRESSION: the relay and the job's hook take Chief's answer to an ordinary single- or multi-tab job checkpoint of a listed kind and audit every tab's options with descriptions, its choice and Chief's rationale` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: a declared kind never makes a question Chief's: a permission or plan ask, a Coordinator ask, an owner approval, the marker answer, a delivery option on a Claude or Codex held menu, a mixed menu, a free-text answer, an unread checkout, a credential or control character and a purchase choice offering an owner-only option stay waiting for the owner at forwarding, relay and hook` in `scripts/lib/herdr-queue-chief.test.mjs`
- `a Chief answer without a rationale, or whose decision record with option descriptions would pass the audit line limit, is refused and the ask stays with the owner` in `scripts/lib/herdr-queue-chief.test.mjs`
- `the delegation audit reads legacy checkpoint lines for the digest and the extra pass` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: Chief's ordinary decisions are capped at 10 per job per window at forwarding and relay, counted per question by repository and card, one attempt per ask, a withdrawal excluded, an uncertain delivery counted, extra passes of both shapes left out, and a new window starting at zero` in `scripts/lib/herdr-queue-chief.test.mjs`
- `ANTI-REGRESSION: a Codex job's hook sets aside Chief's answer to a held menu that offers Yes, deliver on any tab` in `scripts/lib/owner-menu.test.mjs`
- `ANTI-REGRESSION: a job's hook takes Chief's multi-tab answer only where its audit line matches the checked ask and answer, marks every tab as Chief's, and sets aside a mismatched line` in `scripts/lib/owner-menu.test.mjs`
- `ANTI-REGRESSION: a job's hook sets aside a Chief answer that would take its job past 10 decisions in the window` in `scripts/lib/owner-menu.test.mjs`
