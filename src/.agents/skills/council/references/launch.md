# Launching a council member

This file is part of the `council` skill: a section number in it names a section of [its SKILL.md](../SKILL.md).
`<launch>` is the fresh launch folder reserved for this launch and `<request>` the member's request from section 4.
Quote every path.

## Claude

Write `<request>` to `<launch>/request.md`. Use the selected read-only `<seat>` and pass the owner's requested
`<model>` alongside `--agent`. Omit `--model "<model>"` when the seat supplies the model.

```sh
env -u CLAUDE_CODE_EFFORT_LEVEL claude -p --agent "<seat>" --model "<model>" --permission-mode plan --output-format json \
  < "<launch>/request.md" > "<launch>/result.json" 2> "<launch>/stderr.txt"
```

The command clears `CLAUDE_CODE_EFFORT_LEVEL`, which a convening session may set and which would override the seat's
`high`. On native Windows, remove it from the child's environment instead. Require exit 0, JSON `is_error` false
and evidence in `modelUsage` that the member ran on the selected model, allowing known aliases. An explorer's
usage alone cannot establish the member's model. If unverified or mismatched, exclude the member with the cause.
The answer is `result`.

## Codex

Run the selected read-only seat through the
[named read-only seat launcher](../../resume/references/codex.md#named-read-only-seat-launcher) as an owner-requested
opinion, with `<request>` as the frozen assignment, `<launch>` as its private attempt and `opinion delivered in full` as
the completion line of the output contract. Pass an owner-named model to the launcher as the native child's model
in place of the seat default. Require a successful relay and
[Verify the native result](../../resume/references/codex.md#verify-the-native-result) with the child's effective
model matching the selection and effort `high`. The answer is the relayed final message.

## Antigravity and Antigravity Claude

On native Windows, first verify terminal sandboxing as
[Private attempt reservation](../../resume/references/codex.md#private-attempt-reservation) says; without that proof,
leave the member out. Write `<launch>/prompt.md`: the body of `.claude/agents/architect.md` after its frontmatter or,
where only the Codex seats are installed, the `developer_instructions` of `.codex/agents/architect.toml`, then
`<request>`. Write the session-only policy of the
[Antigravity supplemental review](../../resume/references/review-routes.md#optional-antigravity-supplemental-review) to
`<launch>/settings.json`, with `<peer-out>` set to the attempt folder. Then run, with `<model>` set to the listed `-high`
form of the requested model or, when unnamed, the table's model.

```sh
agy --model "<model>" --effort high --sandbox --disable-slash-commands --settings "<launch>/settings.json" \
  --input-format text --output-format stream-json < "<launch>/prompt.md" > "<launch>/events.jsonl" \
  2> "<launch>/stderr.txt"
```

The launch succeeds when the command exits 0 and its `result` event's `status` is `SUCCESS`; the answer is that event's
`response`. Reading `<launch>/prompt.md` from stdin avoids command-line argument length limits on large Round 2 payloads.
