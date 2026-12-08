# Launching a council member

This file is part of the `council` skill: a section number in it names a section of [its SKILL.md](../SKILL.md).
`<launch>` is the fresh launch folder reserved for this launch and `<request>` the member's request from section 4.
Quote every path.

## Claude

Write `<request>` to `<launch>/request.md`, then run:

```sh
env -u CLAUDE_CODE_EFFORT_LEVEL claude -p --agent architect --permission-mode plan --output-format json \
  < "<launch>/request.md" > "<launch>/result.json" 2> "<launch>/stderr.txt"
```

The command clears `CLAUDE_CODE_EFFORT_LEVEL`, which a convening session may set and which would override the seat's
`high`; on native Windows, remove it from the child's environment instead. The launch succeeds when the command exits 0 and its JSON `is_error` is false; the answer is its `result`.

## Codex

Run the `architect` seat through the
[named read-only seat launcher](../../resume/references/codex.md#named-read-only-seat-launcher) as an owner-requested
opinion, with `<request>` as the frozen assignment, `<launch>` as its private attempt and `opinion delivered in full` as
the completion line of the output contract. The launch succeeds when the launcher relays a success and
[Verify the native result](../../resume/references/codex.md#verify-the-native-result) passes with the child's effective
effort `high`; the answer is the relayed final message.

## Antigravity and Antigravity Claude

On native Windows, first verify terminal sandboxing as
[Private attempt reservation](../../resume/references/codex.md#private-attempt-reservation) says; without that proof,
leave the member out. Write `<launch>/prompt.md`: the body of `.claude/agents/architect.md` after its frontmatter or,
where only the Codex seats are installed, the `developer_instructions` of `.codex/agents/architect.toml`, then
`<request>`. Write the session-only policy of the
[Antigravity supplemental review](../../resume/references/review-routes.md#optional-antigravity-supplemental-review) to
`<launch>/settings.json`, with `<peer-out>` set to the attempt folder. Then run, with `<model>` the member's `-high`
model:

```sh
agy --model "<model>" --effort high --sandbox --disable-slash-commands --settings "<launch>/settings.json" \
  --output-format stream-json -p "$(cat "<launch>/prompt.md")" > "<launch>/events.jsonl" \
  2> "<launch>/stderr.txt"
```

The launch succeeds when the command exits 0 and its `result` event's `status` is `SUCCESS`; the answer is that event's
`response`. A prompt longer than the platform's command-line limit cannot launch: leave the member out with that cause.
