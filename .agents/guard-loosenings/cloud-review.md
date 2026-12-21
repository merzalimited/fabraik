# Guard loosenings: Cloud sessions and review runners

The exact boundaries of the approved guard loosenings in this subsystem, indexed in
[the ledger](../GUARD-LOOSENINGS.md). Each boundary is the owner's approval as written and grants only what it states.

## L3

PR / Card: Predates public history (60def4f)

A cloud build session acts on GitHub as the owner through tools no hook observes, bounded only by the `resume`
skill's Cloud build, and any GitHub write it does not allow is a finding. A cloud routine the owner creates acts with
the owner's GitHub identity, so GitHub admits it by that bypass too. Any merge or push to `main` by a routine is a finding.

Guard test:

- None recorded

## L44

PR / Card: #1311

On card #1311 the owner approved running paired reviews on native Windows and dropping local
operating-system account hardening for non-credential workflow worklogs and scratch on a one-developer workstation
or isolated continuous integration runner. A repository may require stricter controls in its own agent instructions.
The runner still reserves the attempt exclusively, requires physical paths inside the checkout, freezes inputs, and
keeps each seat's artifacts from its peer. Product security, credential custody and owner-only credential files still
apply, and untrusted forks stay off self-hosted runners.
The native Windows installed test also verifies a shipped Codex
launch and refuses a real directory junction.

Guard test:

- `review pair command: Windows selection runs a Codex npm shim through Node` in `scripts/lib/review-pair.test.mjs`
- `review pair command: accepts writable POSIX ancestors` in `scripts/lib/review-pair.test.mjs`
- `review pair command: accepts physical POSIX attempt and seat directories despite owner or mode metadata` in `scripts/lib/review-pair.test.mjs`
- `review pair command: refuses an attempt folder another run creates after the existence check` in `scripts/lib/review-pair.test.mjs`
- `review pair command: refuses an attempt or seat redirected after creation` in `scripts/lib/review-pair.test.mjs`

## L63

PR / Card: #434

On card #434 the owner approved that the Herdr direct Codex reviewer's shell check admits an effective
`shell_environment_policy.set` holding exactly `npm_config_ignore_scripts = "true"`, beside the absent and empty `set` it
admitted before, so a Home whose Codex configuration turns npm install scripts off keeps its direct reviewer. The variable
only stops npm running lifecycle scripts, such as `prepare`, in the reviewer's shell; `inherit` stays `none`, and any
other key, value or spelling is still refused.

Guard test:

- `434 ANTI-REGRESSION: the direct reviewer admits an effective shell policy whose only set is npm_config_ignore_scripts = "true", and refuses any other set` in `scripts/lib/review-pair.test.mjs`
