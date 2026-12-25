# Typing an answer into a job

This file is part of the `resume` skill: a section number or quoted heading in it names a section of
[its SKILL.md](../SKILL.md). It holds the procedure of [owner-answer.md](owner-answer.md#typing-an-answer-into-a-job).

The Herdr coordinator reads this section whole where [herdr-lead.md](herdr-lead.md) sends it here. A bold name below
that this file does not hold names a part of that file's "Coordinator" section.

- **Typing an answer into a job.** Carry the owner's answer to the ask reported to him, or `I removed the marker`
  after **Releasing a marked job** rechecks the card. A typed option records no approval. To relay his approval of a deferral, testing gaps or a settings change, first run its
  writer by hand, on the owner's own message, to exit 0: the command under [A Herdr job](owner-answer.md#a-herdr-job), or, for
  an enrolled project's job, the one in the route table of [herdr-home.md](herdr-home.md). Then type the question's
  first option, its direction to the Queue panel: in the steps below that exact label stands for his pick, in the prompt
  and in the recorded answer. Report the approval he gave and that it was recorded, never the typed label as his words. A
  decline, such as `Park the card`, is typed as the option he picked. Type one offered option in a single-select menu with one
  question, or the owner's `No` in a Claude Code permission prompt. The owner answers all other prompts in the original tab, including an
  allow, a plan or a Codex permission prompt. Enter submits the highlight, so use `hc keys` for each key.
  1. Record `status_ms` and `turn` from `hc get <address> --json` when reporting the ask or first reading the marker
     prompt. Before the first key and before Enter, require that job `live`, `status.state` `blocked`, the original
     `foreground.name`, the recorded `status_ms` and `turn`, and the same ask in `hc read <address> --lines 0`.
     Both times, require `waiting-menu` to exit 1 ending `the relay allows typing into the job`.
  2. Move one key at a time with `hc keys <address> down` or `hc keys <address> up`. Read the visible screen after
     each move. Stop after as many moves as there are options if the highlight has not reached his pick.
  3. After the checks before Enter, save `hc read "<address>" --lines 0 > "<dir>/before"`. It must show the same
     ask with his pick highlighted by the menu pointer. Use `sh -c 'hc read "$1" --lines 0 > "$2/check" &&
     cmp -s "$2/before" "$2/check" && hc keys "$1" enter' sh "<address>" "<dir>"` to press Enter only while a fresh
     successful read matches byte for byte. Make `<dir>` private with `mktemp -d` for this answer. Remove it after
     answering or stopping and keep the saved screens out of logs and reports because they can show secrets.
  4. Delivery requires a changed `status_ms` after Enter, the prompt gone and a new visible record of his exact
     answer to that ask. Look for Codex's `answer:`, Claude Code's answered-questions line naming the question and
     option, or `Did not run` naming the denied call. On success quote his message in a one-line report. Otherwise
     report that Enter was pressed and delivery is unconfirmed, and name the tab. If the screen instead shows a
     different new answer or action, say at once that something else may have been answered or run and ask him to
     look there, without quoting the screen.

  Stop pressing keys on an unclear pick, a different prompt, a failed command or changed evidence. Report why
  and name `job <N>`. Name his option, or the offered options if he picked none, only when the latest `hc get` and
  screen reads including the fresh one succeeded and still show the same job and prompt. The owner accepts that
  Enter can still land on a later prompt, an allow included, if he answers the same job in its tab at any time
  he answers that job both there and to the coordinator, or if Claude Code applies a relay decision over 10 seconds
  after the recorded take, including delay in the hook. In the first case the report can also name a record that prompt did not make.
