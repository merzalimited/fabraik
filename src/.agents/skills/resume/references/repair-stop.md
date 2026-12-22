## Repair stop

**Repair** is the bullet of that name under "6. Verify and review" in [review-and-push.md](review-and-push.md).

The job's current approved scope has two repair passes for its plan and two for its code, since a job whose repairs
keep finding new kinds of fault, or keep building what the card never asked for, does not converge by repairing more. A
pass is any seat's check of repaired work, with the repair it checks, a `tester` run included, and any review a
classification finding, a delivery repair or a rebase sends the job back through: the resolved files' review in
[Deliver](deliver.md#delivery), and a Herdr job's setback review after its final rebase and fresh review before a queue
retry in [herdr-job.md](herdr-job.md). A carried review, a retry that needs no new review, an attempt of the external
review add-on, which follows its own skill, and a settlement the session makes as **Repair** says are none. A plan pass
checks a revised plan before the scope's first builder dispatch or the session's own first edit of it; every later
pass, a return to the seat that wrote the plan included, is a code pass. The worklog records each pass before it
starts, with its phase, the kinds of true findings each phase's first review and each pass raised, each rebase check
with its result, and any named-pass yes, which the pass it buys spends. A resumed job reads that record first, and the
session counts it before any pass starts, after a clean second pass too; a count it cannot read is spent.

A rebase check is a review a rebase onto a moved `main` sends the job back through, with no change of the job's own
beyond settling that rebase. The job's first two need no free code pass to start: the worklog records each before
dispatch and classifies it once its validated result returns. A clean one spends nothing. A kind new to the code phase
is non-converging at once, even with a code pass left, and no repair follows. A true finding of a known kind spends a
code pass where one remains, and its repair with any seat check it needs completes that pass; where none remains, no
pass is recorded and no further pass runs: its findings are judged as below. A later rebase check is an ordinary code
pass.

Where a check expected to pass at that stage fails on a regression the pass's own repair introduced, diagnosed before
the pass's seat check runs, the same pass fixes it by up to two builder retries in all, each logged under its pass. A
failure left after the second spends the pass with its seat check unrun and is judged under the **Finding bar**. An
expected failure, a classification stop and an incorrect oracle keep their routes in
[strict-construction.md](strict-construction.md).

Where the owner approves splitting the card and the job continues on one newly scoped slice, that slice becomes the
current approved scope wherever the split fell, with fresh passes, first reviews and building boundary; only the rebase
limit and the Chief pass stay job-wide. The worklog keeps the split record above the slice's count: the owner's
answer, the slice's scope, each phase's passes spent and the kinds of true findings raised before the split.

An owner yes renews nothing, except the split above. Past a phase's cap only a yes to one named pass in that phase buys
it: a push approval, a marker release or a deferral approval buys none, and an owner's approval of optional machinery
adds no acceptance criterion. Where a phase's cap is spent and work still needs a pass, the job asks the owner for one
named pass or recommends parking the card.

Besides that yes, a Chief answer of `Run one more pass` to a `B extra pass` checkpoint, as
[Chief delegation](owner-answer.md#chief-delegation) says, buys one pass past either phase's cap, once per job, and only
while no pass or rebase check of the job has been non-converging.

A pass is non-converging when it raises a true finding of a kind neither its phase's first review nor an earlier pass of
that phase raised; a plan kind is no earlier kind for code. When a phase's second pass, or a named pass after it, still
leaves true findings, no further pass runs: judge them. Where the scope is non-converging, or most of its passes' true
findings land on code, tests or a refusal the job added that the card's
acceptance criteria do not name, stop repairing and recommend to the owner, never more repair, either parking the card
or the smallest design without such additions that still meets every acceptance criterion and keeps every required test
and constraint, saying what it gives up. That recommendation is an owner question, never a Chief checkpoint. The job builds the
owner's pick, and findings it removes are settled by removal; where the removal is a repair **Repair** sends to a reviewer seat, it stays unsettled until a re-check the
owner directs has run. Otherwise the session settles a remaining finding itself as **Repair** says, or simplifies its
claim by cutting it and linking its owning rule, only where the result needs no pass. Every other remaining finding goes
to the owner unsettled, as a choice with a recommendation, and so does one that needs an unsettled design, owner
judgment or evidence that cannot be bounded, or that would change the card's outcome, product meaning or a trade-off it
rests on.

The owner may defer a true finding **Repair** lets him set aside, except one the **Finding bar**'s floor names, one on behaviour the card requires or one that
a test does not discriminate a protected invariant: at any round, that finding is never deferred and never ships
unsettled, and the owner's answer buys one named pass or parks the card. A Herdr job puts a deferral to him only as the
one deferral question [A Herdr job](owner-answer.md#a-herdr-job) gives. Where the scope is converging, its passes' true
findings do not mostly land on additions the card's acceptance criteria do not name, every remaining finding is one the
session settles itself with no pass or one he may defer, and none is of a kind this paragraph first names as never
deferred or needs his design judgment, that question replaces both the named-pass question and the unsettled choice
above: the job settles each no-pass finding, runs the checks, files each follow-up card and pushes the draft pull
request with its final body, then asks it at the final commit, as **A deferral or a settings change** in
[the merge route](herdr-job.md#the-merge-route) says, which also says when it asks again. A remaining finding of a kind
never deferred, or one that needs his design judgment, still goes to him at once as above, with no edit for it before
his answer. Findings are never ignored: **Repair** settles
an upstream finding at any round, and a known limit of an accident-catcher, as the first standing security guarantee in
`AGENTS.md` defines it, by its dismissal at any round, never by a repair.
