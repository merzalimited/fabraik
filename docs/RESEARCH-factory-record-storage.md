# Factory record storage and capture research

Embedded SQLite provisionally leads for local storage of workflow events and selected session content. A private pending directory recovered
validated records after SQLite write contention in a local trial. Langfuse, LangSmith and
Arize Phoenix offer trace viewing and analytics on recorded data. Phoenix is the first candidate for an optional
local viewer, subject to a separate decision. The proposed boundaries below apply to the demonstrated surfaces.
Standalone Codex desktop captured exact assignments by launching a local Codex worker through a disposable sender. The same sender worked from Codex inside Herdr. Claude Code exposed exact native child assignments both standalone and inside Herdr. In a selected project, the installed Codex recorder stores each child assignment that Codex sends through Code Mode to a child the sender launched. It reports every other child send as a gap. Code Mode sending is a project option that Fabraik's installer does not set. [Research card](https://github.com/zaingulel/fabraik/issues/518)

The comparison uses the parent issue's requirements. Observations below apply to the local probes and synthetic
fixtures that produced them. Collector files, SigNoz Community and the three observability platforms are assessed from
documentation and source. Unknown coverage or cost cannot be counted as zero. [Shared record contract](https://github.com/zaingulel/fabraik/issues/517#shared-record-contract)

## Codex capture decision

For a managed command-line job that needs the exact words sent to a child, use a coordinator whose model
advertises native version 1 delegation. In the signed-in Codex 0.172.0 trial, `gpt-5.6-luna` coordinated.
It launched the configured explorer, Sol architect and Astra oracle in separate sessions. Each child received one
inline assignment and two follow-ups. All nine instructions matched byte for byte in the completed parent events
and the corresponding child histories. Each launch identified the actual worker model. Astra received the instructions
and declined the acknowledgment task under its role rules. Sol and the explorer returned the requested acknowledgments.

A local observer attached to `codex exec --json` before dispatch. It read the prompt on each completed
`spawn_agent` or `send_input` event. In each of the three initial brief trials, suppressing the final database write left two exact
rows while the child still recorded all three instructions. A separate App Server read of the explorer's parent
returned the same three prompts. On the default collaboration route, that read exposed activity and identifiers
without the outgoing text. Both reads depend on Codex's own persistence. [App Server items](https://learn.chatgpt.com/docs/app-server#items)

The event field is a rendered preview. Verify it against what the child actually received before claiming complete
coverage for a new input shape. Preserve distinct sends with identical text and ignore replay of the same call
identifier. Check the route at runtime because model catalog changes can affect delegation. Mark missing text as a
capture gap. Nested delegation, inputs containing attachments and event-based capture in ordinary desktop chats need separate proof.

A further trial compared a 1,873-byte multiline handoff, including its final marker, across the event, database and
child history. Two identical follow-ups produced two distinct records. Replaying all three completed events left
three rows. This establishes fidelity for the tested text length and replay behaviour for the sampled identifiers.

### Standalone Codex desktop without Herdr

For a Fabraik-managed assignment, the tested desktop route starts a local Codex worker with `codex exec --json`.
In the trial, the sender accepted the assignment once per attempt. It saved the exact bytes under a fresh send identifier before submitting them on standard input.
It obtains the worker’s thread identifier from Codex. Follow-ups resume that identifier. The desktop caller needs an authenticated local Codex executable.
The sender has no Herdr dependency. The worker received the literal assignment and ran no Fabraik recording step.
[Codex non-interactive mode](https://developers.openai.com/codex/noninteractive)

| Caller in the live trial | Independent evidence |
|---|---|
| Standalone Codex desktop chat | The worker answered all three tasks. Its native history matched all 88 launch bytes and all 58 bytes of both follow-ups. |
| Default Codex coordinator inside Herdr | The coordinator invoked the same sender and its worker returned all three answers. Native history matched all three outgoing assignments. |

On each route, a fresh App Server reader found three distinct native user-message identifiers. Duplicate text retained separate send identifiers.
The sender deliberately skipped one secondary SQLite write per route. Both workers still answered. Replaying the sender’s saved inputs restored one row per caller. Repeating that replay added zero.
A separate replay from each worker’s native history restored one deliberately omitted row. A second replay added zero.
Herdr also produced a rejected launch attempt before the coordinator retried successfully. Its input remained in the attempt store. Its separate receipt recorded no worker acceptance.
The native worker records identify the receiving thread. A production sender still needs to bind the originating coordinator and seat to that thread.
[Codex App Server items](https://learn.chatgpt.com/docs/app-server#list-thread-items)

This trial proves the separate-worker route for synthetic text. Normal Fabraik dispatch does not use the trial sender.
Before adoption, verify the selected role, sandbox and guards through the normal job entry point.
Direct calls to the built-in Codex child tools retain the limit below.

### Ordinary desktop and Herdr dispatch

A child received one assignment and two identical follow-ups in an ordinary Codex desktop chat. It answered all three.
The desktop chat reader and the App Server child history exposed zero incoming user messages. In that trial, the inspected history and hook output exposed no readable copy of those inline assignments.
The installed handoff hook and the separate sender trial below cover file-based assignments. They do not establish automatic inline capture.

A second default Codex coordinator ran in a real Herdr terminal. Its child answered the launch and both follow-ups.
The child history again exposed zero incoming user messages. The parent history contained the three prompts sent
*to the terminal*. The launch matched all 275 bytes. Each follow-up retained 194 of the 196 sent bytes, losing both trailing spaces.
Terminal input and assignments the running agent sends to children are distinct records.

With native version 1 selected in a separate Herdr terminal, Codex recorded one child launch and two follow-ups automatically.
Both sides retained the tested Unicode, newline and trailing spaces. The parent recorded three distinct call identifiers,
the sender, the same child and the exact assignment bytes for all three. The duplicate follow-ups remained distinct.
Replaying the recorded parent events through a fresh SQLite connection restored the deliberately omitted row.
A second replay through another fresh connection inserted no rows.
This test used a Luna coordinator. Automatic capture through the built-in child tools remains unverified on the default routes.
[Codex App Server items](https://learn.chatgpt.com/docs/app-server#items)

A disposable sender wrapped Fabraik’s existing Herdr command adapter. One call saved the exact outgoing argument and
submitted that same argument to Herdr. A real terminal accepted the launch and both identical follow-ups. Another
Herdr terminal issued the second follow-up. Each send had a separate identifier. The source retained all 48 launch
bytes and all 54 bytes of each follow-up, including their final spaces. The recipient answered both follow-ups.
Suppressing the final secondary write left its source intact. Two separate recovery runs restored one record and then zero.
This tests the adapter with a real sender and recipient. The stock Fabraik coordinator did not contain the trial wrapper.

For default desktop and Herdr child calls, Fabraik still needs a supported source that exposes the exact outgoing text and a stable send identifier.
The inspected native tools, hooks and public history did not provide that combination on the default route.
The [installed Codex recorder](#installed-codex-recorder) uses the native source that the Code Mode project option provides. On the default route it reports each child send as a gap.
[Codex hooks](https://learn.chatgpt.com/docs/hooks)

### One Fabraik launch operation from either surface

A disposable Fabraik launcher accepted the assignment as a single argument in the existing desktop chat and in a real Herdr shell.
The launcher saved that text under a fresh identifier before sending its file reference to a persistent Codex worker.
Follow-ups used the same launcher against the existing worker. The worker read its assignment to answer and performed no trial recording.

| Where the caller ran | Where the child appeared in the Herdr terminal list |
|---|---|
| Existing Codex desktop chat | A new top-level Codex terminal |
| Existing Herdr shell | A new Codex terminal with the calling shell as its parent |

Each caller sent one 79-byte assignment and two identical 58-byte follow-ups. Both workers answered all three.
An independent comparison matched all six saved bodies, including the line break, accented characters and final spaces.
The six sends had distinct identifiers. With the final secondary write suppressed for each caller, its worker still answered.
The first replay restored exactly those two records. The next replay added zero.
The secondary records in this test were files. The separate native-event trial above exercised SQLite recovery.

The launcher gives Fabraik control of the assignment before dispatch. Its worker appears in Herdr even when launched from desktop.
The trial used disposable code and synthetic tasks. Using this launcher for ordinary Fabraik child requests still requires production integration.
Raw calls to Codex’s built-in child tools remain outside its coverage.

### Record the assignment at its source in desktop jobs

Use the Fabraik operation that creates the assignment as its source of record. Give each intended send its own
identifier and save the exact text as the ordinary job input. Send a reference to that saved assignment.
The worker reads the authoritative text to do the work. It supplies no telemetry. Derive the local database
record from that same source. Retain the authoritative assignment outside disposable job state through the agreed retention window.
A failure in the separate recording system must leave valid job input usable.
The shared contract requires instrumentation at the originating operation. [Shared record contract](https://github.com/zaingulel/fabraik/issues/517#shared-record-contract)

The existing builder-launch hook bound a 2,985-byte handoff to the native child. Its digest matched the one
computed on the sender's original file. The child received a short instruction to use its bound handoff and
returned the requested comparison result.

In a separate desktop trial, the sender flushed each synthetic assignment to a private file under its own identifier.
It then returned the dispatch reference. The coordinator passed the reference to
the native launch and follow-up tools. The worker answered all three tasks without copying or logging the prompts.
Independent reads matched the sender's bytes, including Unicode, two trailing spaces and the final newline.
Two identical follow-ups retained separate identifiers. Deliberately suppressing a downstream database write
left the second follow-up intact at its source and the worker answered it. The missing database row was a
diagnosed gap. Reconciliation from the sender files restored only the missing row. A second pass changed nothing.
A fourth assignment remained prepared and was never dispatched.

Retrying preparation with the same identifier and bytes returned the same reference. Conflicting bytes were
refused. An unpublished assignment produced no reference. Record preparation separately from a native dispatch
result. A crash between sending and recording acceptance leaves delivery uncertain. The coordinator supplied
the native references and recorded acceptance in this trial. A single production dispatch operation and automatic
reconciliation of native acceptance remain to be implemented. The saved bytes are the task body. The literal
native message in this route is the short reference.

### What a worker receipt can establish

In a synthetic trial, participating Fabraik workers recorded inline assignments as they arrived in a Codex desktop chat.
The coordinator used the default collaboration tools in the existing chat. The worker's standing handoff instructed
it to submit the received synthetic text to a local recorder before answering. The handoff contained no assignment
text. The recorder accepted only byte strings whose digest matched the preapproved fixture. The worker supplied the
text itself. The receiver assigned sequence numbers. The two locked sends below used trial-assigned identifiers.
The receipt costs an extra tool call and depends on the worker following its instructions. That call can leave
another copy in native history outside the database deletion policy. The digest allowlist establishes no general
secret exclusion for real assignments.

The first launch exposed a real failure. The worker added a trailing newline. The recorder rejected the mismatch
and stored nothing. After the receipt instructions clarified line endings, a fresh worker recorded its launch
assignment exactly. It also recorded a 625-byte, multiline Unicode checklist twice as two separate sends, and a
message queued while it was busy. The database confirmed the second checklist even though the worker could not
confirm acceptance from its tool output. A separate short follow-up with its content write suppressed still left
a receipt call in the worker's visible history and a correct answer.

A worker receipt is optional, worker-reported corroboration. A receipt matching the sender copy shows the worker submitted those exact bytes.
Attribution to a particular send requires a matching identifier and evidence of how the worker obtained the text.
Track prepared, received and durably stored as separate outcomes. Two sends can share one worker turn.
Without a sender copy, label stored text as worker-reported and unverified. Report delivery as unverified when native evidence is missing. An unknown send can be missed without notice. The desktop
history for the sampled workers showed their calls and responses but supplied no first-class incoming message.
Passive coverage of arbitrary desktop chats and retrospective recovery of earlier prompts remain unverified.

For a desktop job using a saved handoff, use that file as the source of the child's instruction. A local observer can copy
those exact words into SQLite when the sender finishes writing the file. Keep the dispatch and child identifiers
alongside the content only when the native runtime supplies a matching link. A saved file alone proves preparation.

A disposable observer saw two writes to the same synthetic handoff file in a signed-in desktop trial. With its second
database write suppressed, a separate read found one exact row. Codex independently recorded a start and a
follow-up for the same child. The child read the file and returned the expected answer twice. The observer rejected
a file outside the chosen name and a synthetic credential marker. These checks establish the sampled allowlist only.

The before-tool hook ran in signed-in Codex CLI 0.172.0. Its three call identifiers matched one launch and two
follow-ups to one child. The child returned all three expected replies. No string field in the three hook inputs exactly
matched its expected instruction. The stored message fields were opaque. A separate prompt-submission hook ran for the parent
and produced no child-prompt rows. The tested hook failed to capture the inline child instructions. Coverage of other desktop delegation paths remains unknown.

The automatic shell observer also passed its recorded and suppressed comparison. Both the desktop parent and a
sampled child received the expected Git guard refusal. The historical delivery-hold replay distinguished a match,
a missing record with a readable witness, and an unavailable witness. A hold removal alone cannot identify a human
response.

In one pair of identical file-based follow-ups, observer processing took 0.560 milliseconds with the database write
and 0.173 milliseconds with it suppressed. Observer processor time was 0.550 and 0.171 milliseconds respectively.
The database occupied 8,192 bytes. Codex reported child turn durations of 3.316 and 2.731 seconds.
A single pair cannot establish typical overhead. Added whole-session token use remains unknown.

### Observer-only capture and community fork evidence

Passive capture means Codex sends while external code records. Proving exact delivered bytes needs a receiver-side
match, not just a sender journal. Codex `rust-v0.172.0` exposes V1 as `multi_agent_v1.spawn_agent` and V2 as
`spawn_agent`. In [issue #28058's Nov 13 paginated-history check](https://github.com/openai/codex/issues/28058#issuecomment-6852365800),
82 returned items lacked received instructions. The corresponding rollout held readable headers and encrypted
payloads. A separate [Nov 26 comparison](https://github.com/openai/codex/issues/28058#issuecomment-7196854620)
reports readable V1 assignments, opaque V2 assignments, and readable T3 Code assignments. These are distinct send
paths. The versioned [rollout-trace reducer](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/rollout-trace/src/reducer/tool/agents.rs#L694-L736)
matches sender and recipient content, including opaque encoded payloads. But matching ciphertext cannot prove the
readable assignment that produced it.

Codex `rust-v0.172.0` also supports stock Code Mode. An integration test invokes `collaboration__spawn_agent` with
a mocked provider
([launch test](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/core/tests/suite/code_mode_agent_message_tests.rs#L29-L72),
[child assertion](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/core/tests/suite/code_mode_agent_message_tests.rs#L162-L185))
and verifies that the child receives the exact plaintext task. A planning test covers `spawn_agent`, `send_message`
and `followup_task` in Code Mode when
`features.multi_agent_v2.non_code_mode_only=false`
([tool availability](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/core/src/tools/spec_plan_tests.rs#L3151-L3197)).
These tests establish source support, not an external recorder or live desktop trial. The local model catalog marks
`gpt-6.2-sol` as `code_mode_only`. Its `multi_agent_tools_in_code_mode` field is unset. The versioned
[model catalog](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/protocol/src/openai_models.rs)
and tool-availability test above distinguish model selection, V2, and nested visibility.

Signed-in trials used unmodified `gpt-6.2-sol` with Codex CLI 0.172.0. The CLI ran outside and inside Herdr. The
bundled desktop was 0.171.0-alpha.13.2. With `features.multi_agent_v2.non_code_mode_only=false` in the trusted, reloaded project
configuration, each route sent one native launch and two identical `followup_task` messages. Recipient histories
matched the complete bodies, including trailing spaces, and showed three unique child message IDs per route. The
desktop also sent native `send_message` and `followup_task` messages with identical UTF-8, newline, emoji and two
trailing spaces; both appeared as separate child messages. In the same desktop app, an untrusted project layer
produced headers and encrypted content. This demonstrates exact local native recipient history for the tested,
opt-in route, not the default route. The local catalog selected Code Mode; V2 was enabled, with no nested visibility
override. Fabraik sent no messages and agents did no logging. The temporary trust was removed and the desktop chat
archived. [Live trial receipts](https://github.com/zaingulel/fabraik/issues/518#issuecomment-7263432344)

These trials establish no universal path coverage and no new trust permission on owner projects or a release.

Ignat Remizov's [fork report](https://devpost.com/software/auditable-multi-agent-codex) demonstrates one launch with
matching parent and child bytes. Its [pinned delivery contract](https://github.com/ignatremizov/codex/blob/e2a58445af6c4f0d833b09b6aa05d03b72755be7/docs/multi-agent-message-delivery.md)
describes implementation support for launch and follow-up messages. Only `plaintext` binds one readable assignment
string to the child's input. `encrypted_with_audit` accepts a separate sender-supplied readable string without
verifying that it equals the opaque delivered content. This is a modified Codex CLI; standalone desktop compatibility
and duplicate exact-byte acceptance are not demonstrated. Codex DAG passively pairs opaque sends by source identifiers.
Its collector does not verify a sender journal against delivered text
([collector](https://github.com/codesholic/codex-dag/blob/2dca7db6dcbee6ef6befe9df6132c368b5c0b39f/src/monitor/collector.py#L234-L264),
[project](https://github.com/codesholic/codex-dag/tree/2dca7db6dcbee6ef6befe9df6132c368b5c0b39f)). A separate
[open fork proposal](https://github.com/iqdoctor/codex/pull/1) adds an opt-in plaintext mode; it is not a stock Codex
setting.

### Installed Codex recorder

The Codex recorder is `.codex/hooks/record-factory-dispatch.mjs`. Codex runs it after `collaborationspawn_agent`,
`collaborationfollowup_task` and `collaborationsend_message`, so no agent logs anything. In a selected project it
stores a send only when every row below holds.

| The recorder requires | How it knows |
|---|---|
| A readable message | The tool-call identifier has the form `exec-<version 4 UUID>`. Codex's Code Mode broker mints it for a nested call, whose message is plain text ([source](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/core/src/tools/code_mode/delegate.rs#L323)). A direct call carries the model's own identifier and an encrypted message. The message must also not be an encrypted token, which starts `gAAAAA`, whatever identifier carries it. |
| A send Codex accepted | Codex emits the post-tool event only after the tool succeeded. A launch answers with the child's canonical path and a follow-up with empty text. |
| A child this sender launched | A launch links the answered path, such as `/root/name`, to its sender. A follow-up is stored only for a linked child, named by that path or by its task name alone. |
| An identified sender | The root chat's session identifier, joined to the calling agent's identifier when a child sends. |

The recorder prints nothing on standard output and always exits 0, so it never changes a send. It reports every
other matched send on its error output and stores nothing for it. Codex 0.172.0 uses a hook's error output only when
the hook exits non-zero
([source](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/hooks/src/events/post_tool_use.rs#L192)).
Whether any Codex surface shows these reports was not tested.

| Report | When |
|---|---|
| `Child dispatch archive gap (assignment excluded).` | A direct, encrypted send, an assignment that is not well-formed text, one whose detected credential has an uncertain extent, or one over 65,536 bytes |
| `Child dispatch archive gap (unverified target).` | A message to a parent, to another sender's child, to a child launched before the project was selected, or by a relative name of several parts |
| `Child dispatch archive gap (unavailable).` | An unexpected event shape, a child whose name looks like a credential, or an archive that cannot be opened |
| `Child dispatch archive gap (storage full).` | The archive has reached its size limit. The send is kept only where pending storage still had room |
| `Child dispatch archive projection pending.` | The assignment is in pending storage. `status` finishes the write once the reporting database can be written |

To record a project's Codex child assignments on Linux:

1. Select the project with the archive command below.
2. Set `non_code_mode_only = false` under `[features.multi_agent_v2]` in the project's `.codex/config.toml`. Without
   it Codex sends child messages directly and the recorder reports each one as a gap.
3. On each machine, trust the project and approve the recorder when Codex asks to trust the new hook.

A stored row means Codex accepted the send, not that the child read it. Coverage depends on the coordinator model
sending through Code Mode; `gpt-6.2-sol` did so for every send in the trial below. The identifier rule comes from
Codex `rust-v0.172.0` source and the two builds tried. The event names no Codex version, so recheck the rule when
Codex changes how it names nested calls.

The option costs the coordinator tokens. On Codex CLI 0.172.0 with `gpt-6.2-sol`, a request that used no tool carried
26,623 input tokens with the option and 26,265 without. A coordinator that launched one child and waited 150 seconds
for it used about 216,000 input tokens with the option. Without it the same task used about 159,000. Each setting ran
three times, every run returned the child's answer, and the totals varied by under 100 tokens. Most of that input
was cached. The cost on a full job was not measured.

Sends that overlap wait up to two seconds for one another before one reports a gap. In a stress run of 2,000
launches, eight at a time, the recorder stored all 2,000. A project keeps links to the 1,024 children it linked most
recently. A launch delivered again links its child again. A follow-up to a child whose link was given up is a gap.

A blind live trial ran the installed recorder, which holds no expected text, digest or child name. Random child names
and messages were generated only after the recorder was installed, trusted and the project selected. The bundled
desktop build 0.171.0-alpha.13.2 ran twice. The first run used `codex exec`, without the window. The second used the
desktop window, where each prompt was pasted and sent in the app. The third run was Codex CLI 0.172.0 in a real Herdr terminal. Each run
made seven sends: two launches, two identical follow-ups, a queued `send_message` and two further follow-ups. Two
messages carried a synthetic password.

| Checked against each child's own Codex history | Desktop build without its window | Desktop window | Codex in Herdr |
|---|---|---|---|
| Sends stored, each with its own identifier | 7 of 7 | 7 of 7 | 7 of 7 |
| Stored bytes, recipient and order equal what the child received, including accents, emoji, Japanese text, a line feed, a tab and trailing spaces | Yes, for the 6 delivered | Yes, for all 7 | Yes, for all 7 |
| Queued `send_message` to an idle child | Stored at send time, never delivered: the process ended before the child next woke | Stored at send time, delivered when the child next woke | Stored at send time, delivered when the child next woke |
| Synthetic passwords | Child received the original; no archive file held it | Same | Same |
| Final database locked | 3 rows pending and `status` failed; after release `status` restored 3 and a repeat added none | 3 rows pending; after release `status` restored 3 and a repeat added none | 4 rows pending and `status` failed; after release `status` restored 4 and a repeat added none |

The trial did not include a child launching its own child, which the hook test covers. The temporary trust, the test
terminal and the archives were removed.

### Codex builder handoffs

The builder handoff guard is `.codex/hooks/check-builder-handoff.mjs`. It gives a starting Codex builder its checked
handoff as plain text, whatever the Code Mode option is set to. It also starts a separate, detached process to store
that text, in the worktree that held the handoff. The guard tells that process only the session, the builder and a
digest of the text. It gives the process no input, output or Node option of its own and does not wait for it. The
process reads the bound handoff file from that worktree with the reader the guard used. That reader refuses a link
or a special file it finds on the path. The process stores the file only while it still carries the text the builder
was given. The guard itself loads none of the archive's modules. Nothing the archive does can delay or change what
the guard allows, refuses or hands over. The guard holds the archive's size limit as a number of its own, and the
hook test fails if the two differ. For a bound handoff it compares the text's length with that number, then computes
that digest and starts the process. It does neither of the last two for a text longer than 65,536 UTF-16 code units,
which always exceeds the archive's byte limit. A text within that length can still exceed the byte limit, and the
process then stores nothing. For a builder with no bound handoff the guard does none of this.

| Stored field | Value |
|---|---|
| Project | The repository whose worktree held the handoff, which stores it only when selected |
| Sender | The root chat's session identifier. The start event names no launching agent |
| Send identifier | `handoff-` followed by the builder's agent identifier |
| Operation | `start` |
| Assignment | The handoff the guard bound, with any detected credential replaced |

The row holds what the guard gave the builder. The launch message is a separate send. Sent directly it stays
encrypted, and the recorder above still reports it as a gap. Nothing checks it against the handoff. Follow-ups to a
builder and assignments to every other seat are stored only through the Code Mode option.

The storing process has nowhere to report. A handoff the archive cannot keep leaves no row and no report. That covers
a handoff over 65,536 bytes, one holding a credential of uncertain extent, and an archive that is unusable. It also
covers a handoff file changed, removed or replaced by a link, and a worktree removed, before the storing process read
the file. A worktree that is only moved before then can still be recorded; that case was not tested.

The storing process starts in the folder that held the handoff and identifies its project only when it stores. That
folder could come to belong to another selected project between the guard's answer and that moment. If it then held
an identical handoff file, the handoff would be recorded under that project. A folder on the file's path could also
be swapped for a link while the process reads, and that link would be followed. The digest would then admit only a
file with the same text. Neither case was tested.

The hook test drives the guard with synthetic builder starts, one of them from a main checkout while a second
worktree holds the handoff. It holds the storing process before that process has read anything and sees the guard
finish first. While the process is held it changes the handoff file and sees nothing stored. It sees the same with a
link put in the file's place or its folder's place. It also sees the process load no startup code from the worktree.
A handoff of 65,536 bytes is stored. For one a single character longer the guard computes no digest and starts no
process. For a shorter handoff of more bytes than the limit it does both, and nothing is stored. For a builder with
no handoff it starts no process. Across those four calls the test sees the guard load none of the archive's modules.
In a second case a worktree of the selected project, holding the same handoff file, takes another project's folder.
Again nothing is stored. A live builder launch was not driven with it.

The required check's Windows job runs this test file when a change reaches the hooks. Windows gives the archive no
file owner or mode checks, so the archive refuses it. Every test that needs the archive skips there and names that
refusal as its cause. The others run. One sees the archive refuse to select a project. One sees the guard give a
builder its handoff, the storing process run to its end, and nothing stored. One sees the guard give the same answer
when that process cannot start. What the skipped tests hold is not checked on Windows.

## Claude Code capture decision

On Claude Code 2.1.332, use the before-tool event for the exact outgoing child assignment. In the sampled session,
its tool-call identifier matched the native Agent action and its complete prompt. The reported child transcript
belonged to the selected parent session. Its first instruction and final reply matched the captured values.

The enabled run captured the parent prompt and reply, shell command and output, child instruction and child reply.
With content writes suppressed, the recorder stored zero content rows. Claude's native histories still showed the
same actions and replies. In both runs, the parent and child Git guard refused the dry-run commit.
These hooks and histories share a runtime. Concurrent loss of both sources would leave coverage unknown.

A standalone Claude run and a Claude coordinator in a real Herdr terminal both used native `Agent` and `SendMessage`.
The standalone parent sent one launch and two identical follow-ups. The Herdr parent sent one launch and four identical follow-ups to the same child.
The sender’s native tool inputs preserved the exact assignments. The child history retained the launch verbatim and the exact follow-up text within a runtime-added message.
Repeated representations of a single tool call shared its identifier. Distinct follow-ups had distinct identifiers.
A live observer omitted one SQLite write per route. Both children answered every task. Fresh reads restored one row per route, then zero.
[Claude Code subagents](https://code.claude.com/docs/en/sub-agents#resume-subagents)

### Native Claude dispatch with a locked projection

Separate standalone and Herdr runs each sent one native `explorer` launch and two identical follow-up messages. Neither worker received logging instructions.
Native sender inputs and queue rows matched byte for byte, including identifiers and bodies, while the reporting database was locked.
Status restored all three rows after release. A second read added zero. The inputs covered Unicode, line feed endings and two trailing spaces.
Claude sent a single line feed where the test requested a carriage return and line feed, before recording.

The installed recorder stores a follow-up only for a child its sender launched. It repeated this trial on Claude Code
2.1.332, standalone and in a Herdr terminal, with messages generated after the project was selected. Each route stored
six of six sends with distinct identifiers. Stored rows equalled the sender's native inputs in order, and each child
received every stored message. Two synthetic passwords were masked in the archive and delivered intact. With the
reporting database locked, two rows stayed pending. `status` restored both after release, and a repeat added none.
[Issue receipt](https://github.com/zaingulel/fabraik/issues/518#issuecomment-7261232308)

The Claude recorder is `.claude/hooks/record-factory-dispatch.mjs`. Claude Code runs it before `Agent` and
`SendMessage`, and after `Agent` to link the launched child to its sender. It stores a send before the handoff guard,
a deny rule or a permission prompt has decided on it. A stored Claude row therefore shows a send that was attempted.
A launch that is then refused leaves a row, and its retry leaves a second. The recorder reports a gap with the lines
in [the report table](#installed-codex-recorder), as a `systemMessage` that Claude Code shows the user
([hooks reference](https://code.claude.com/docs/en/hooks#json-output)). Claude Code discards the error output of a
hook that exits 0. On Claude Code 2.1.332 a synthetic before-tool hook's `systemMessage` arrived as a notice in a
live run's output, and the tool still ran. The recorder itself was not driven live to a gap.

On Linux, run each archive command from the selected project's root. Commands affect only the private archive selected at that path.

| Command | Effect |
|---|---|
| `node scripts/child-dispatch-archive.mjs select` | Selects the project and creates its archive if needed. It also finishes a selection that an earlier run left half made. |
| `node scripts/child-dispatch-archive.mjs status` | Reports retained and pending rows, and reconciles pending rows. |
| `node scripts/child-dispatch-archive.mjs delete` | Deletes the archive selected at that path. |

A selection belongs to one repository. If a different repository later takes the same path, every command but `delete` fails until `delete` removes the earlier archive.

The archive keeps every record until `delete` removes the project's archive. No record expires by age, and no
command removes a single record. The reporting database holds at most 1 GiB and pending storage at most 8 MiB, and
an assignment over 65,536 bytes is not stored. When the reporting database is full a send stays in pending storage.
When that is full too the send is not stored. Either send is reported as storage full, and `status` then prints
`failed (storage full)`. Nothing is removed to make room. `delete` removes the archive at once. A project keeps only
its newest 1,024 child links.

Each selected project has its own folder under `.fabraik-child-dispatch` in the user's home folder. The reporting
database is `archive/records.sqlite` in that folder, an ordinary SQLite file. To keep recording once it is full,
run `status` first, which undoes a write that stopped midway. Then copy that file elsewhere while no session is
running, and run `delete` and `select`.

A launch row names no child. The sender's link to its child is kept apart from the rows and carries no launch
identifier. The archive therefore cannot say which launch assignment a child received.

These Linux commands document a candidate, not a shipped release. They do not install capture or prove dispatch coverage.
The archive screens an assignment before writing either pending storage or the reporting database. The `exact` disposition retains every assignment byte. A detected, bounded credential span receives the fixed `[REDACTED]` replacement in the Fabraik copy. An uncertain detected value causes the body to be omitted. A named credential whose value sits on the next, deeper-indented line is screened like one on the same line. A plain value that runs onto further lines, or sits below a comment line, is uncertain. An unmarked secret can still enter the archive, where it stays until `delete`. The child receives the original assignment, and the runtime keeps its own history. Replay accepts only already-screened bytes.

If corrupt pending rows prevent a complete status count, status reports the archive as unavailable. Recovery can still project valid sibling sends while leaving unsafe or conflicting rows unresolved. Such a row stays in pending storage until `delete`, and `status` reports the archive as unavailable until then. New sends are still recorded. Copy `archive/records.sqlite` elsewhere before `delete` if the records matter.

Windows remains unsupported pending access-control verification: `select` fails there. With no archive a project reads as unselected, and an archive found there is refused. Default Codex native child dispatch remains an open capture gap, which the [installed Codex recorder](#installed-codex-recorder) reports per send. With the Code Mode project option it records the assignment. A builder's handoff is stored without that option, as [Codex builder handoffs](#codex-builder-handoffs) says. The authenticated separate-worker sender trials above remain a distinct route. Upstream issue [#28058](https://github.com/openai/codex/issues/28058) records the readable-assignment gap. Issue [#33284](https://github.com/openai/codex/issues/33284) requests exact plaintext for `spawn_agent`, `send_message` and `followup_task` at the blocking pre-tool hook before dispatch. It also requires binding approved text to the delivered payload.

Native approvals go to the connected app-server client. A separate sender cannot preserve approval requests to the user's desktop or terminal. Native spawning can assign a role, but `thread/start` has no role field. Fabraik-side binding does not establish runtime-enforced role identity. Fabraik's native dispatch remains unverified.

The scoped collector ignored an excluded synthetic session. A synthetic credential marker reached the permitted native
session and was absent from the checked Fabraik database and trial files. The collector accepted only known fixture
values. This establishes exclusion of the tested marker; general secret filtering remains unverified.

| One Claude sample per condition | Baseline | Capture enabled |
|---|---:|---:|
| Elapsed time | 8.895 s | 9.072 s |
| User and system processor time | 3.502 s | 4.160 s |
| Maximum resident memory | 273,020 KiB | 275,464 KiB |
| Input / cache creation / cache read / output tokens | 8 / 398 / 100,147 / 317 | 8 / 400 / 100,147 / 317 |

The table compares a separate baseline and instrumented pair. In the content-fidelity pair, capture took 8.731 seconds and write suppression took 8.482 seconds.
The accumulated trial database used 20,480 bytes. The observer made no model calls. These samples cannot attribute the
token or latency differences to capture. Typical overhead and peak disk use remain unknown.

## Recovering a write when SQLite is busy

The original direct writer lost a synthetic record under a competing write lock. A disposable Linux trial reproduced the loss.
It then recovered locked writes by saving each validated event in a private pending directory before attempting SQLite. It flushed the file, published it atomically under its event identifier and
flushed the directory. Recovery removed the pending copy only after the database transaction committed. The
database compared both identity and content on replay.

A worker in the ordinary desktop chat received the same 93-byte inline assignment twice, under two distinct trial
identifiers. On the first send, a separate reader found the exact bytes in pending storage and zero database rows
while the lock was held. After a manually started recovery the reader found one exact row, and replay left it at one. On the second send, a fresh recovery
process observed the lock, retried and committed the waiting record after release. The final database contained
both sends exactly once and the pending directory was empty. The worker completed the requested task both times.
The trial started the retry process. Starting recovery automatically with the desktop app needs implementation.

Separate fixtures covered competing writers, identical retries, conflicting content, and process termination
while locked or after commit but before pending cleanup. The synthetic command retained its original exit status.
An additional drain test found that a conflicting identifier could block later records. After repair, recovery
retained the conflicting record for diagnosis, preserved the original database row and committed the independent
record exactly once. A failure to publish to pending storage produced a diagnostic and left no recoverable copy.
Power loss, exhausted disk, cross-platform filesystem semantics and production retention limits need separate
verification. Include temporary and pending files in the same privacy, size and deletion policy as the database.

## Proposed local storage and access boundary

For owner decision, we recommend one versioned SQLite store per selected project in private per-user application data outside the checkout.
Keep structured events and available session content linked by observed identifiers. A local reader should open
the selected store read-only. Leave ambiguous projects, sessions and children uncaptured and report those gaps.

Filter before writing any Fabraik copy. Keep content inert, exclude secrets, and withhold payloads whose safe
handling cannot be established. Native histories have separate access, retention and deletion rules.
For each capture store, require explicit byte limits, including journals and temporary maintenance space.
The owner decided against an age limit: the child dispatch archive keeps every record until deliberate deletion.
Support deliberate project-store deletion including its sidecars after closing readers and writers. No particular
production limits or secure-erasure guarantee were established by this trial.

These are recommended design boundaries for a subsequent implementation. Broad capture remains unsuitable for release until
credential exclusion and enforceable storage limits have been demonstrated with representative content.
Report observed omissions. Mark coverage unknown when source evidence is unavailable, including for human-response attribution.

## What the evidence establishes

Read-only version probes observed the Codex command-line interface (CLI) `0.167.0` and Claude Code `2.1.319`. The trial
used Node.js `26.13.0` and its built-in SQLite application programming interface (API), with SQLite `3.54.0`.
Current provider documentation may describe features newer than the installed runtimes.

The owning [receipt implementation](../src/scripts/run-log.mjs) records command arguments and execution metadata in a
branch worklog. Its `main` returns failure if receipt writing fails after a successful run. It preserves an existing
child failure or signal, as the [receipt tests](../src/scripts/lib/run-log.test.mjs) verify. The existing wrapper runs
ordinary commands and can supply evidence within an approved read boundary. Its records and failure policy fall short of
the earlier content-free, fail-open proposal. The [Codex adapter tests](../src/scripts/lib/codex-hook-adapters.test.mjs) and
[workflow contract tests](../src/scripts/lib/workflow-contract.test.mjs) use synthetic hook inputs. They do not prove
native runtime delivery or an independently persisted witness surviving factory-writer suppression.

## Candidate boundaries and costs

The resource figures in this table come from provider documentation. The SQLite fixture sizes appear with the trial
results below. The managed handoff sample above measures one local pair. Whole-session overhead remains unknown.
Keep native dispatch distinct from the authenticated sender experiment. Approvals reach the connected client, and app-server thread start has no native role field. A job-service client or Fabraik binding does not demonstrate native user approvals or runtime-enforced role identity.

| Boundary | Embedded SQLite | OpenTelemetry Collector with filtered local files | SigNoz Community |
|---|---|---|---|
| Shape and format | Local database file with an application-owned allowed schema and identity rules | Receiver/processor/exporter pipeline; OpenTelemetry Protocol (OTLP) JSON or protobuf files | Collector, storage/query services and user interface; OTLP ingestion and Logs API reads |
| Added service and ports | Embedded use needs no listener or service; filesystem permissions govern access | Collector process/configuration; receiver endpoints and ports depend on selected inputs | Current Docker guide uses Foundry and requires Docker/Compose, at least 4 GB allocated memory, ports 8080 and 4317/4318; 8000 only for optional Model Context Protocol (MCP) server |
| Read and secret boundary | A narrowly approved local read-only connection is possible; no database credential required for embedded use | Approved file access, format and rotation-aware reads; receiver authentication/binding require a configuration decision | Ingestion has no key by default; scoped service-account query credentials are a separate boundary; Logs API pagination matters |
| Retention and disk | Application policy, database settings and journal accounting needed; row deletion alone is not a file-size bound | Size rotation and rotated-file retention available; inactive-file age alone does not trigger rotation | Documented defaults: logs/traces 15 days, metrics 30 days; new retention settings apply to newly ingested data; age is not a hard byte bound |
| Egress | Local database operations need no network; runtime/prototype egress is a separate untested question | Destinations and receiver exposure depend on effective pipeline configuration; local output alone proves no global zero-egress property | Statistics reporting is enabled by default and separately configurable; disabling it alone does not prove every component has zero egress |
| Unproved integration work | Deterministic capture, validation, replay policy, retention, fail-open diagnostics and reconciliation | Same capture/identity/gap work plus filtering, exporter durability and restart/read semantics | Same capture/identity/gap work plus stack lifecycle, scoped query access, retention and egress verification |

The comparison draws on the [Node SQLite API](https://nodejs.org/api/sqlite.html),
[Collector file exporter](https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/main/exporter/fileexporter/README.md),
[SigNoz Docker installation](https://signoz.io/docs/install/docker/),
[self-hosted ingestion](https://signoz.io/docs/ingestion/self-hosted/overview/),
[Logs API](https://signoz.io/docs/logs-management/logs-api/overview/),
[service accounts](https://signoz.io/docs/manage/administrator-guide/iam/service-accounts/),
[retention](https://signoz.io/docs/userguide/retention-period/) and
[statistics reporting](https://signoz.io/docs/telemetry/).

The child dispatch archive keeps every record until deliberate deletion. The consumer read boundary remains open.

### SQLite

Node's SQLite API is synchronous. `DatabaseSync` is a deprecated alias for `Database`. The API supports read-only
access and defaults to zero lock timeout. [Node SQLite API](https://nodejs.org/api/sqlite.html)

SQLite documents atomic transactions across interruption subject to filesystem/hardware assumptions. Write-ahead
logging (WAL) allows concurrent readers with one writer, requires the same host and adds sidecar files. Readers can
impede checkpoint progress and grow the WAL. The trial used a rollback journal. [Atomic commit](https://sqlite.org/atomiccommit.html),
[WAL](https://sqlite.org/wal.html)

Durability depends on effective settings. Unknown PRAGMA statements are silently ignored, so configuration success is
not verification. A page limit does not account for all sidecars or temporary maintenance space. Uniqueness can reject
identity reuse, but `IGNORE` skips violations and `REPLACE` can delete existing rows; neither implements the required
identical-replay versus conflicting-replay distinction. Ordinary deletion leaves reusable pages and may retain deleted
bytes; it promises neither shrinking nor secure erasure. [PRAGMAs](https://sqlite.org/pragma.html),
[conflict handling](https://sqlite.org/lang_conflict.html), [VACUUM](https://sqlite.org/lang_vacuum.html)

### Observed SQLite trial

The disposable copy of the ordinary receipt command ran a child that exited successfully. Before implementation the
focused test failed because the expected metadata row was missing. With the recorder, all eight reported tests
passed, including the unchanged parent test and its seven subcases. The fixtures exercised automatic receipt emission
and projected synthetic hook payloads. They checked
allowed metadata, rejected input and version shapes, replay and conflicting identity, and preserved child outcomes on
storage failure. All 12 deliberate faults triggered their intended assertions, with passing checks after restoration.

The trial verified effective settings of zero lock timeout, 4,096-byte pages, `DELETE` journaling, `synchronous=FULL`
and a 1,024-page cap. Prior rows remained readable when the database reached 4 MiB. In a separate fixture the recorder
refused the 101st record and all 100 prior rows remained readable. With a held write lock, it diagnosed a missed write
and preserved the child's exit status of zero. In concurrent runs without a forced lock, both records sometimes
committed and sometimes one was missed with a diagnostic. That loss leaves capture incomplete.

A handwritten SQLite transaction fixture tested process interruption. Reopening retained committed siblings. During the
open transaction the database and journal measured 8,192 and 4,616 bytes respectively, 12,808 bytes combined. That is a
single footprint sample. Peak storage, recorder interruption, reboot and power-loss recovery remain untested. Restarting
and removing a separate fixture job directory left the store readable until final trial cleanup.

A direct recorder probe passed one allowed write and eight diagnosed path refusals with targets preserved. These
covered a database symlink and hardlink, a redirected parent, a noncanonical alias, and the reserved database name
and its three sidecar names. The path probe and additional fault checks addressed the implementation security review's two evidence
gaps within this trial. The trial scratch and data directories were verified unused before removal and absent afterward.
Receipts remain in the private job worklog.

### Collector files

The transform processor can keep selected keys and replace bodies, but resource attributes, bodies and other serialized
fields must all be considered. Inference: filtering only log attributes cannot establish the parent's strict allowlist;
filtering after an upstream raw write cannot undo that persistence. Transform-error handling needs its own privacy
proof. [Transform processor](https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/main/processor/transformprocessor/README.md)

The file exporter does not fsync and does not support `sending_queue`, `retry_on_failure` or `timeout`. Rotation is
opt-in; `max_days` prunes rotated files without causing rotation, and `append` defaults false and cannot accompany
rotation. Grouped output adds documented drop/truncation cases. Its standard file receiver reads uncompressed,
newline-delimited OTLP JSON. These are material limits for durable, replay-safe history; restart/readback semantics
remain untested. [File exporter](https://github.com/open-telemetry/opentelemetry-collector-contrib/blob/main/exporter/fileexporter/README.md)

Generic Collector persistent queues cannot be attributed to an exporter that does not support them. Queue overflow,
retry expiry, disk failure and misconfiguration can lose telemetry. Pipeline acknowledgement is not an independent
source-coverage witness. [Collector resilience](https://opentelemetry.io/docs/collector/resiliency/)

## Shared-contract evidence matrix

This matrix records the earlier storage-fixture results. Its untested entries apply to that fixture comparison.
The capture decisions above report the later installed-runtime results.

| Parent property | SQLite documentary position | Collector/files documentary position | SigNoz Community documentary position | Observed result / remaining proof |
|---|---|---|---|---|
| Automatic capture from ordinary operations | No runtime instrumentation supplied by database | Receives emitted telemetry; pipeline is not an originating workflow operation | Ingests emitted telemetry; backend is not automatic factory capture | Automatic receipt emission observed through the disposable ordinary subprocess. Installed capture untested |
| Parallel sessions, worktrees and runtimes | Transactions and constraints available; contention matters | File pipeline does not define factory event identity or cross-writer isolation | Query/storage stack does not define factory event identity | Synthetic writes retained whole rows. A locked write missed a record and diagnosed the loss. Parallel native coverage is unknown |
| Interrupted/partial writes | Atomic commit documented within its assumptions | No fsync; host-crash loss documented | Exact deployed ingestion/storage durability not established | Committed siblings remained readable after interruption of the handwritten SQLite fixture. Recorder interruption and power-loss recovery untested |
| Replay and conflicting identity | Explicit application policy needed beyond uniqueness | No demonstrated factory deduplication policy | No demonstrated factory deduplication policy | Synthetic identical replay added no row and kept the original ingestion time. A conflicting replay was diagnosed and refused |
| Malformed/hostile input and unknown versions | Schema/validation policy required | OTLP parsing does not validate the factory schema contract | OTLP ingestion does not validate the factory schema contract | Synthetic malformed, oversized and unknown-version inputs were diagnosed and refused. Valid siblings remained readable |
| Retention and bounded disk | Retention, page budget and all auxiliary bytes need policy | Rotation options exist; full bound depends on effective configuration and file population | Time-to-live defaults exist; byte budget not established | SQLite page and row caps exercised. One database-plus-journal footprint sampled. Peak storage and production retention remain unknown |
| Cleanup and restart survival | File location/lifetime must be outside removed job state | Output location, append/rotation/readback and process lifetime matter | Persistent volumes and retention matter | Separately stored rows survived synthetic fixture removal and process restart. Trial directories were removed after evidence preservation |
| Truncation, failed writes and gaps | Must diagnose database refusal/loss | Export errors/counters cannot detect every upstream omission | Backend visibility cannot detect every upstream omission | Synthetic lock, path, invalid-store and cap refusals produced diagnostics. Native gaps and incomplete witness windows remain unverified |
| Independent persisted witness | Database acknowledgement is not independent | Exporter acknowledgement or a copy of its input is not independent | Ingestion acknowledgement or a mirrored factory stream is not independent | No independence demonstrated; native/provider candidates below require suppression and failure-window evidence |
| Work versus owner-interaction coverage | Session row cannot prove no questions | Session telemetry cannot prove no questions | Session search cannot prove no questions | Unknown: bounded independent request/resolution/channel population; no zero-help or autonomy inference from absence |
| Strict metadata allowlist | Schema can constrain writes; adapter still required | Every serialized field and transform error path must be constrained | Filtering must precede forbidden persistence, including upstream components | Synthetic forbidden fields were absent from the trial database, journal and recorder output. Native payloads untested |
| Fail-open ordinary jobs and unchanged gates | Adapter must diagnose failure without changing child result | Client/export failure behaviour needs demonstration | Client/backend failure behaviour needs demonstration | Synthetic recorder failure preserved child outcomes. The existing receipt failure policy differs. Native guard preservation remains unverified |
| Provenance and identity distinctions | Application-owned observed/declared/inferred fields | Transport fields are not semantic provenance | Stored attributes are not semantic provenance | Unknown: runtime/version/surface, session/subagent/attempt/request distinctions and necessary relationships |
| Semantic purpose within the action | No semantics supplied by database | No semantics supplied by transport | No semantics supplied by backend | Untested: optional declared inline purpose, unclassified when absent, no content mining or extra owner prompt |
| Calls, tokens and context cost | Synchronous local API is not a measured total cost | Standard transport is not a measured total cost | Stack prerequisites are not a measured total cost | Unknown: baseline/instrumented latency/resources, observable added calls/tokens including inline metadata; no dedicated telemetry turn or routine context injection |
| Approved consumer read boundary | Local read-only file candidate | Filtered file read candidate | Scoped query/API candidate | No format/location/read path selected permanently or approved for use; generated web zero-egress contract remains a constraint |

The preceding primary-source sections ground storage capabilities. The parent issue grounds required semantics;
the runtime sources below ground prospective capture and witness surfaces. Unsupported paths stay outside a
demonstrated claim, while a missed mandatory event on a supported path fails acceptance even when diagnosed.

## Documented runtime surfaces and the guard prerequisite

In the earlier headless comparison, sampling stopped at the guard check. The exact baseline and instrumented headless invocations of Codex and
Claude Code lacked a verified inventory of loaded and trusted project guards. Both synthetic guard subprocess tests passed
(2 of 2). A separate interactive hook listing would only describe its own invocation. No recorder hook was enabled
and zero workloads ran in that comparison. The signed-in Codex and Claude results appear in their respective capture decisions above. [Codex adapter tests](../src/scripts/lib/codex-hook-adapters.test.mjs),
[workflow contract tests](../src/scripts/lib/workflow-contract.test.mjs)

The documented interfaces cover different populations. Lifecycle, tool execution, permission decisions and owner
questions each need their own observation and correlation evidence.

| Runtime/source | Documented candidate and granularity | Limits and installed verdict |
|---|---|---|
| [Codex hooks](https://learn.chatgpt.com/docs/hooks) | Session/turn/tool/subagent events; common `session_id`, turn IDs on scoped events and separate agent identities where exposed | Subagents use parent session ID; transcript format is unstable. Hosted/specialized tool paths can bypass hooks. Content-bearing payloads need filtering. Before-tool delivery and parent prompt submission observed in the signed-in CLI. Coverage beyond the sample is unknown |
| [Codex app-server](https://learn.chatgpt.com/docs/app-server) | Thread/turn/item lifecycle and approval/question request IDs; persisted item reads witnessed the sampled native version 1 sends | Host integration is distinct from exec JSON output or passive observation of all existing clients. Persisted items can contain content; no approved content-free read or retention window demonstrated |
| [Codex telemetry](https://learn.chatgpt.com/docs/config-file/config-advanced) | Opt-in OpenTelemetry (OTel) conversation, API/stream and tool events | Batching/shutdown, process and sink failures affect coverage. Prompt redaction alone is not a full field allowlist. Project-local configuration cannot redirect `otel`. Installed export/persistence/independence unknown |
| [Claude hooks](https://code.claude.com/docs/en/hooks) | Session/subagent lifecycle and tool identifiers; `AskUserQuestion` provides a bounded question-tool candidate | Tool inputs/results and assistant text can contain content. Permission-about-to-ask, prompt-submit and stop are insufficient. Prompt, tool and child delivery observed on 2.1.332. Human resolution attribution and cancellation remain unknown |
| [Claude monitoring](https://code.claude.com/docs/en/monitoring-usage) | `tool_decision` correlates by `tool_use_id` with decision/source; beta `tool.blocked_on_user` documents user-wait outcomes | Source/host distinctions and version floors apply; detailed logging can carry content. Same-process/export failures can correlate with writer loss. Installed durable witness and retention/cap behaviour unknown |

**Request/resolution verdict:** current documentation offers prospective support on bounded channels for both runtimes;
installed headless support and capture are **untested**. Codex `serverRequest/resolved` means answered or cleared:
turn start, completion or interruption can clear a pending question, and host clients may resolve automatically.
A paired request, host response and cleanup cause are needed to distinguish a human answer without retaining its text.
[Codex request flow](https://learn.chatgpt.com/docs/app-server#toolrequestuserinput)

Claude `AskUserQuestion` can be answered programmatically through hook `updatedInput`; in print mode the documented
question flow needs a permission host. Invocation/result pairing alone therefore cannot establish human help, and a
headless sample lacking a host does not settle interactive support. Permission-decision metadata may support a
narrower population with demonstrated source semantics. [Claude question flow](https://code.claude.com/docs/en/hooks#tools-that-require-user-interaction),
[decision events](https://code.claude.com/docs/en/monitoring-usage#tool-decision-event)

The read-only CLI discovery found `--ignore-user-config` on **`codex exec` only**, not top-level Codex or app-server.
Disposable configuration merging, hook trust and guard preservation need separate verification. The owner authorized
the ephemeral option, which excluded normal native persistence and native-file inspection. The documented Codex
`--ephemeral` and Claude `--no-session-persistence` options would suppress session persistence in those samples.
Subsequent signed-in trials with normal persistence verified the specific native evidence described above.

## What an independent witness could establish

Independence must be demonstrated against failure or suppression of the factory writer, with common failure modes,
source granularity and retention/drop/cap windows recorded. Native persistence may be a candidate even when privacy
choices exclude it from a trial. No personal sources were inspected to settle availability.

| Candidate evidence | Bounded discrepancy it could reveal if independently persisted and demonstrated | What it cannot establish |
|---|---|---|
| Native session/provider identity | A source session lacks its factory counterpart | Individual action intervals or absence of owner questions |
| Native tool decision/result keyed by tool ID | A particular source tool operation lacks its factory record | Unsupported tools, other channels or human answers without attribution |
| Native host request plus response/cleanup identity | A captured request or resolution is missing for that host channel | Freeform chat, other clients or human response from cleanup alone |
| Provider publish/artifact identity or an existing receipt | A supported publish/run lacks a corresponding factory event | Earlier unrecorded work or conversation; an unapproved receipt read is not granted here |
| Factory mirror, heartbeat or acknowledgement | Writer/transport activity | Independent capture completeness |

Shared runtime-process death, disabled exporters, batching, dropped attributes, common sinks and retention expiry can
remove both signals. A live stream disconnected before persistence leaves a gap. Missing, inaccessible, expired,
dropped, capped or non-independent evidence leaves its window **unverified**. A mismatch establishes neither intent
nor cause. A matched session never supplies a zero-owner-help denominator. Freeform owner chat remains unknown without
independent evidence of the channel, request and resolution.

## What Langfuse, LangSmith and Phoenix could add

Keep embedded SQLite as the provisional local record for #518. Consider self-hosted Phoenix first if Fabraik needs an
optional trace viewer for content-free events. Consider Langfuse for richer usage and cost reporting, and LangSmith for
managed monitoring and repeatable evaluations. These are documentary recommendations. Only the separate SQLite trial
produced local observations. [Research card](https://github.com/zaingulel/fabraik/issues/518)

### Packaged capture and operational fit

| Platform | Claude Code and Codex capture | What Fabraik could use |
|---|---|---|
| Langfuse | Official integrations use Stop hooks to reconstruct turns from local transcripts and include prompts, replies and tool inputs and outputs. The Codex plugin also handles attachments. For a custom route, Langfuse accepts OpenTelemetry Protocol (OTLP). Build spans from allowed fields before export. Self-hosted server masking runs after the raw events have landed in blob storage. [Claude Code](https://langfuse.com/integrations/developer-tools/claude-code), [Codex](https://langfuse.com/integrations/developer-tools/codex), [OTLP](https://langfuse.com/integrations/native/opentelemetry), [masking](https://langfuse.com/self-hosting/security/data-masking) | Session and step timelines, token and estimated cost breakdowns, dashboards and scores on observed work. Hosted service or a self-hosted web and worker stack with PostgreSQL, ClickHouse, Redis and blob storage. Automatic project retention depends on edition, and a cloud viewing window does not delete stored data. [Usage](https://langfuse.com/docs/observability/features/token-and-cost-tracking), [dashboards](https://langfuse.com/docs/metrics/overview), [scores](https://langfuse.com/docs/evaluation/core-concepts), [stack](https://langfuse.com/self-hosting/configuration/scaling), [retention](https://langfuse.com/docs/administration/data-retention) |
| LangSmith | Official plugins for both runtimes send conversation and tool content when enabled and unmuted. Muting keeps trace structure and substitutes placeholders for content. A manual choice overrides the default, applies from the next turn and leaves earlier uploads in place. Plugin metadata can include repository and Git identity. Muting and pattern-based secret redaction do not demonstrate Fabraik's field allowlist. Custom OTLP ingestion and client-side input, output and metadata controls are available. [Claude Code plugin](https://github.com/langchain-ai/langsmith-claude-code-plugins#hide-a-conversation), [Codex plugin](https://github.com/langchain-ai/langsmith-codex-plugins/blob/971c1b4867a78cdaef443e05ac049e561cf09773/README.md#L119-L135), [OTLP](https://docs.langchain.com/langsmith/trace-with-opentelemetry), [client controls](https://docs.langchain.com/langsmith/mask-inputs-outputs) | Dashboards and alerts for trace volume, latency, errors and cost, plus dataset comparisons and code-based evaluations. The self-hosted option is a Kubernetes deployment offered as an Enterprise add-on. [Dashboards](https://docs.langchain.com/langsmith/dashboards), [alerts](https://docs.langchain.com/langsmith/alerts), [evaluations](https://docs.langchain.com/langsmith/evaluation-types), [self-hosting](https://docs.langchain.com/langsmith/self-hosted) |
| Arize Phoenix | Arize's coding harness adapters support both runtimes and can send spans to Phoenix. The installer defaults content flags off when unattended and on in the first interactive setup. Even with the flags off, the Claude hook writes raw prompts into local state before redaction, and the Codex notify renderer can export the absolute working directory. Phoenix can receive custom OTLP spans without these adapters. OpenInference masking controls apply to instrumentors that implement them. [Harness setup](https://github.com/Arize-ai/coding-harness-tracing#non-interactive-install), [Claude state](https://github.com/Arize-ai/coding-harness-tracing/blob/093943feba7624e6c1e6a5e41ce6a8d75e98f94d/tracing/claude_code/hooks/handlers.py#L384-L392), [Codex spans](https://github.com/Arize-ai/coding-harness-tracing/blob/093943feba7624e6c1e6a5e41ce6a8d75e98f94d/tracing/codex/hooks/handlers.py#L445-L474), [masking](https://arize.com/docs/phoenix/tracing/how-to-tracing/advanced/masking-span-attributes), [ingestion](https://arize.com/docs/phoenix/learn/tracing/how-tracing-works) | Local or hosted trace inspection, token and estimated cost tracking, datasets and experiments. The local server can use SQLite or PostgreSQL and needs a listener, access controls and retention configuration. Self-hosted trace retention defaults to unlimited. Check egress separately because Phoenix documents analytics and a pricing-catalog fetch. [Features](https://arize.com/docs/phoenix/), [self-hosting](https://arize.com/docs/phoenix/self-hosting/deploying-phoenix), [configuration](https://arize.com/docs/phoenix/self-hosting/configuration), [pricing catalog](https://arize.com/blog/phoenix-automatic-model-pricing-updates/) |

With an approved allowlist, any of the three could help explain slow or failed review and verification steps. They
could also compare attempts and show measured token use where runtimes expose it. Fabraik would still have to supply
the links between an idea, specification, delivery unit, session, attempt and receipt, with provenance and explicit gaps.
Model-judged evaluations and prompt replay are separate experiments with their own input and model-call costs. Use
synthetic fixtures or already approved metadata for experiments. Construct allowed events before any telemetry buffer,
debug output, attachment handling or network export. [Shared record contract](https://github.com/zaingulel/fabraik/issues/517#shared-record-contract)

### Which missed approvals could be detected

None of the three platforms establishes independent approval coverage on its own. It could surface a mismatch
only if a second source records the same bounded event even when the factory writer misses it. An exporter,
collector or second destination receiving the writer's events adds a view of delivery. An alert or evaluation
over those same events cannot establish which event never arrived. [Shared record contract](https://github.com/zaingulel/fabraik/issues/517#shared-record-contract)

| Population | Evidence that could be reconciled |
|---|---|
| Fabraik advance approval | An existing GitHub approval comment can independently witness that the bounded record exists. It cannot establish the originating owner instruction, including when an agent posted the record using the same GitHub identity. [Owner gates](../AGENTS.md#owner-gates), [approval record](https://github.com/zaingulel/fabraik/blob/4404821c821f76a595db9268a7c3834978359047/src/scripts/lib/advance-approval.mjs) |
| Runtime tool permission | Claude Code decision telemetry offers a tool-use ID, decision and source. Arize's Claude hook emits request and automatic-denial spans, which do not establish a human resolution. Codex App Server offers explicit request IDs and client responses on a bounded host channel. Its resolved notification also covers cleared requests, and the separate question channel can resolve automatically. Both runtime candidates need separately demonstrated persistence and attribution. [Claude decision event](https://code.claude.com/docs/en/monitoring-usage#tool-decision-event), [Arize permission spans](https://github.com/Arize-ai/coding-harness-tracing/blob/093943feba7624e6c1e6a5e41ce6a8d75e98f94d/tracing/claude_code/hooks/handlers.py#L1179-L1252), [Codex approval flow](https://learn.chatgpt.com/docs/app-server#approvals) |
| Freeform owner messages | A human response requires independent evidence of the request, its resolution and the channel. A session or model call only establishes that work occurred. [Shared record contract](https://github.com/zaingulel/fabraik/issues/517#shared-record-contract) |

For each additional surface, compare an ordinary event with its database write suppressed against an independent source. Include automatic or cleared requests and missing or expired source evidence
as distinct outcomes. If a viewer is warranted, test one local Phoenix candidate with synthetic forbidden values
and representative metadata. Check wire payloads, local state, logs and queues, then exercise replay, concurrent
and interrupted writes, conflicting IDs, invalid records and unknown versions. Verify restart and cleanup survival,
retention and disk bounds, read access, failure diagnostics, job outcomes, egress and overhead. The comparison has
no installed or benchmark evidence for these three platforms.

Replay needs particular care in Langfuse v4. It explicitly disclaims consistent results for records sharing an ID,
so Fabraik would need to establish its replay guarantees separately. [Langfuse update semantics](https://langfuse.com/faq/all/tracing-data-updates)

## Remaining #518 acceptance

| Acceptance | Present evidence | Still required |
|---|---|---|
| 1. Compare every shared property | Documentary comparison and synthetic SQLite observations, including the original lock loss, pending-directory recovery and historical hold-removal replay | Cross-runtime coverage and production durability remain unverified |
| 2. Demonstrate installed capture | Both runtimes passed the sampled guard checks. The installed builder hook bound the sender handoff. The installed Claude recorder stored native launches and follow-ups standalone and in Herdr, with exact queue recovery and no agent logging. The [installed Codex recorder](#installed-codex-recorder) passed a blind live trial on the desktop build, with and without its window, and in Herdr: seven of seven sends stored per run with distinct identifiers, bytes and recipients equal to each child's own history, synthetic passwords masked in the archive and delivered intact to the child, and locked final writes restored by `status` with no duplicates. The builder handoff guard stored the handoff it bound to a builder in the hook test. Earlier trials covered a separate local Codex worker, shell completions and native version 1 inline text | Codex capture of anything but a builder's handoff needs the Code Mode project option and a coordinator model that sends through it; a default, direct send is reported as a gap. A live builder launch was not driven with handoff recording. [Upstream issue #28058](https://github.com/openai/codex/issues/28058) records the readable-text gap, and [#33284](https://github.com/openai/codex/issues/33284) requests exact plaintext at the blocking pre-tool hook before dispatch. A stored Codex row shows a send Codex accepted and a stored Claude row a send that was attempted; neither shows delivery. A live child-of-child send was not driven. Native approval delivery and runtime-enforced role identity remain unverified: approvals go to the connected app-server client, and `thread/start` has no role field. The exact loaded and trusted guard inventory remains unverified. Independent human request, resolution and channel evidence remain unverified |
| 3. Measure overhead | Fixture sizes, one Codex handoff pair and paired Claude runtime measurements | Typical overhead and attributable whole-session token impact remain unknown |
| 4. Select demonstrated boundary | Per-project SQLite and a local read-only consumer are recommended. The archive keeps every record until deliberate deletion, within byte limits | Production bounds, deletion behaviour and general secret exclusion need implementation proof |
| 5. Remove trial-owned state | Disposable stores are removed after verification. Aggregate receipts are retained in the private job worklog | Synthetic Codex threads follow native retention. Earlier failed browser-trial evidence remains private in the job worktree |
