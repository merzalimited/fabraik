# Run Fabraik's Linux, Windows and macOS checks locally

Fabraik's [tests workflow](../.github/workflows/tests.yml) can send its Linux jobs to one fresh-container runner, its
Windows installed shards to an independently owned Windows 11 guest and its macOS installed shards to a disposable Tart
machine on a separate Mac. All three routes default to hosted runners. Install the
[Linux service](../.github/ci-runner/fabraik-ci-linux.service), [Linux entry point](../.github/ci-runner/run-linux.sh),
[Windows service](../.github/ci-runner/fabraik-ci-windows.service), [fence](../.github/ci-runner/fence.rules),
[guest preparation scripts](../.github/ci-runner/windows/provision.ps1) and the three macOS sources in the `macos`
folder beside them, the [launcher](../.github/ci-runner/macos/run-macos.sh), the
[launch agent](../.github/ci-runner/macos/com.fabraik.ci-macos.plist) and the
[guest preparation script](../.github/ci-runner/macos/provision.sh), only through the gates below. Their source presence
establishes no installed isolation, live route result or completed security sign-off.
Windows product activation and licence entitlement remain owner-deferred and unverified; technical acceptance and
closeout do not depend on them and must not imply that either is complete.

This manual owns Fabraik's local continuous integration (CI) operation. It does not provision customer machines;
the installer and manifest do not distribute these templates. Personal host paths, addresses, credentials and
installation records belong in the host's personal guide. The [testing strategy](TESTING-STRATEGY.md#6-which-suites-run-where)
owns evidence requirements; the [installation matrix](INSTALL.md#installation-matrix-and-evidence) describes the
same installed checks whichever native Linux, Windows or macOS runner is selected.

## Select a route

The tests workflow reads the runner selections only for a pull request whose head repository and base repository
are both the private `zaingulel/fabraik`. Public repositories, forks, other repositories and events without a head
repository ignore all three variables, including invalid values. Any jobs they run use the GitHub-hosted routes
`ubuntu-latest`, `windows-latest` and `macos-latest`.
[GitHub workflow contexts](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts) ·
[GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)

On the private same-repository route, `LINUX_TEST_RUNNER` selects `reach`, both quality shards (`quality_shard_1` and
`quality_shard_2`), both Linux installed shards (`installed_linux_shard_1` and `installed_linux_shard_2`), the
`docs_check` job and the final `test` job. On a ready pull request, `reach` validates it before checkout or
classification. Both quality shards wait for `reach`, and the first skips the site package install and type check only
when `reach` reports `site=false`. When `reach` reports `suites=inert` or `suites=notes`, only `reach`, `docs_check` and `test` run, as
[Which suites run where](TESTING-STRATEGY.md#6-which-suites-run-where) says. [Testing
strategy](TESTING-STRATEGY.md#6-which-suites-run-where)

| `LINUX_TEST_RUNNER` value | Linux route | Result |
|---|---|---|
| Unset, empty or `hosted`, with any capitalization | `ubuntu-latest` | Hosted Linux checks |
| `laptop`, with any capitalization | All of `self-hosted`, `Linux`, `X64`, `fabraik-laptop-linux` | Requires the matching local runner |
| Anything else, including surrounding whitespace | `ubuntu-latest` | `reach` fails validation; no passing required check |

Linux accepts values such as `HoStEd` and `LaPtOp`, using only uppercase and lowercase letters from the American
Standard Code for Information Interchange (ASCII), to match
[GitHub's case-insensitive expression comparison](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#operators).
Values are not trimmed. The invalid-value hosted route lets validation report the cause even when the laptop is off.

On that same route, `reach` also validates `WINDOWS_TEST_RUNNER` and `MACOS_TEST_RUNNER`. The two
`installed_windows_shard_*` jobs and the two `installed_macos_shard_*` jobs use its runner outputs. On either route,
the second Windows shard runs the hook-test step when the change reaches the hooks. On a pull request whose base is
`main` and whose every changed path is on the Windows skip list, `reach` reports `windows=false` and both Windows shards
start no Windows runner; a merge group always reports `windows=true`.

| Variable value | Windows route | Result |
|---|---|---|
| Unset, empty or `hosted` | `windows-latest` | Hosted Windows checks |
| `laptop` | All of `self-hosted`, `Windows`, `X64`, `fabraik-laptop-windows` | Requires the matching local runner |
| Anything else, including case changes or whitespace | None | `reach` fails with the accepted values |

| `MACOS_TEST_RUNNER` value | macOS route | Result |
|---|---|---|
| Unset, empty or `hosted` | `macos-latest` | Hosted macOS checks |
| `mac` | All of `self-hosted`, `macOS`, `ARM64`, `fabraik-mac-macos` | Requires the matching Mac runner |
| Anything else, including case changes or whitespace | None | `reach` fails with the accepted values |

Windows and macOS values remain case-sensitive. Documentation deployment and sweep-scope stay hosted; these variables
change only the test workflow's routes. A release never changes `WINDOWS_TEST_RUNNER`. It certifies its release commit
on hosted Windows through the manual [release candidate workflow](../.github/workflows/release-candidate-windows.yml),
which reads no repository variable. [The release step](INSTALL-RELEASE-REFERENCE.md#release-notes-template) owns that
procedure. Selecting Windows laptop routing changes Windows Server coverage to Windows 11 coverage, and selecting the
Mac route replaces hosted macOS coverage with the guest's macOS release. Record the actual operating-system release in
each run; the hosted `windows-latest` and `macos-latest` images can change. The default merge-result checkout, action
pins, job commands, draft behavior, cancellation, read-only workflow token and non-persisted checkout credentials remain
the workflow contracts. The final `test` requires successful reach and, unless `reach` reports `suites=inert` or `suites=notes` as [Which
suites run where](TESTING-STRATEGY.md#6-which-suites-run-where) says, all eight shard jobs: both quality shards, both
Linux installed shards, both macOS installed shards, and a Windows shard pair that either succeeded or, on a pull
request only, was skipped because `reach` said Windows was not reached; a reached hook-test step that fails fails the
second Windows shard. An unavailable laptop cannot supply a passing required check.

### Windows installed run requirements

Every `installed_windows_shard_*` run reaches its temporary files through an 8.3 short name, as
hosted Windows does: before any test the job creates a fresh long-named folder in the runner's temporary folder, points
`TEMP` and `TMP` at its short path, and fails, running no further test step, when that folder gets no short name of its
own. The job also sets `FABRAIK_REQUIRE_8DOT3=1`, under which the short-name test in `scripts/lib/board.test.mjs` fails
where it would otherwise skip. The volume holding the runner's temporary folder must therefore make 8.3 short names;
[the guest's setup](#install-and-seal-one-fabraik-machine) checks that on the laptop.

### Prove the public route

Use the configured production Herdr cap of 12 as the initial cutover baseline.
[Coordinator configuration reader](../scripts/coordinator.mjs)

The publication card owns live validation on `merzalimited/fabraik`. Keep private delivery available until the
public proof passes. Retain both accepted checks on the private ready candidate's exact head. Record all three
personal runner labels, job conclusions and the successful Windows hook step for that candidate.
[Publication card #1333](https://github.com/zaingulel/fabraik/issues/1333)

1. Inspect the organization's runner-group policies, including inherited groups, before exposing the target repository.
   Check which groups can serve the target when it is public. Verify zero eligible self-hosted runners from the
   target's repository registrations and group access. Do this before making the target public, enabling Actions
   or publishing the workflow if that step would let public forks run. Stop if either read is incomplete or any
   self-hosted runner is eligible.
   [GitHub runner-group access](https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/manage-access)
2. Under **Settings → Actions → General**, set **Require approval for first-time contributors** and read it back.
   If using the repository endpoint, use `/repos/merzalimited/fabraik/actions/permissions/fork-pr-contributor-approval`.
   Send `approval_policy` as `first_time_contributors` with `PUT` and verify the same value with `GET`.
   Fine-grained tokens need repository **Administration** write for `PUT` and read for `GET`.
   [GitHub Actions repository settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository) ·
   [GitHub fork approval endpoint](https://docs.github.com/en/rest/actions/permissions#get-fork-pr-contributor-approval-permissions-for-a-repository)
3. Verify that the effective Actions event policy permits the `pull_request_target` event that starts
   [sweep-scope](../.github/workflows/sweep-scope.yml). GitHub's default policy can block this event in a public
   repository without an applicable policy. Resolve any required policy change through separate authorization and
   review before cutover. [GitHub event policy](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target#default-policy-for-pull_request_target)
4. Open a draft and confirm that `ci-control-no-test` runs on hosted Linux and that no `test` check appears.
   Use a documentation-only ready pull request against `main` that changes only a path on the Windows skip list,
   such as this manual. Confirm that both `installed_windows_shard_*` jobs are skipped and `test` succeeds.
5. Use a real first-time contributor's ready fork pull request with a harmless change under `scripts/lib/`.
   Keep the workflow files and test commands intact. Record the `tests` approval hold before any job in that
   workflow executes. Have a maintainer with write access inspect the change and record their approval of the run.
   Confirm that both `installed_windows_shard_*` jobs succeed and that the **Run the hook tests** step of `installed_windows_shard_2` succeeds.
   [GitHub fork approval procedure](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks)
6. Record the pull request and run links, exact head, base and tested merge revisions, and each job conclusion.
   Read the actual labels and images for every executed job and confirm they are GitHub-hosted. Require a successful
   `test` on both ready probes. Confirm GitHub's branch rules accept the matching contexts `test` and `sweep-scope`.
   An expected job skip, such as `sweep-scope` on an ordinary branch, counts only if GitHub accepts it for the tested
   revision. Verify that the effective protected merge path requires a trusted maintainer's review of changes to
   the required workflow and its coverage contract. An independently trusted control may provide the same
   protection. Confirm that the review or control applies to the exact revision being merged. A GitHub Actions
   context name or a successful probe alone cannot show that an edited workflow preserves the Linux, macOS and
   Windows gate. If that protection cannot be proved, the publication card owns resolution. Unexpected execution,
   runner placement or a missing or failed required check also stops cutover.
   [GitHub required-check and skip behavior](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks) ·
   [GitHub branch rules for review](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-a-pull-request-before-merging) ·
   [GitHub pull request workflow source](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target#risks-of-pull_request_target)

#### Prove the native merge queue

Run this probe after the publication card creates and verifies the exact public target named in
[Architecture seams](../AGENTS.md#architecture-seams). Keep private delivery and its runners available until the
probe passes. [Queue delivery card #1332](https://github.com/zaingulel/fabraik/issues/1332)

1. Enable only **Require merge queue** for `main` under the queue card's authorization. Read back the effective
   branch rules and the rulesets that supply them, including inherited rulesets. Check applicable branch
   protection and ruleset bypass entries. Require one active queue rule and pull-request-only delivery with no
   bypass. Record **Squash** (`SQUASH`), **Only merge non-failing pull requests** (`ALLGREEN`) and
   **Build concurrency** of two (`max_entries_to_build: 2`).
   [Effective branch rules](https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch) ·
   [GitHub merge queue settings](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue#managing-a-merge-queue)
2. Read back the effective required contexts `test` and `sweep-scope`, each restricted to the trusted GitHub Actions
   App, integration 15368. Match that source to the actual check runs. Verify the trusted review protection from
   the public route check and record the workflow revisions it covers.
   [Required check sources](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets#require-status-checks-to-pass-before-merging)
3. Prepare two eligible, reviewed job pull requests. Use a hook-reaching change in one to exercise Windows.
   Before either enqueues, record each exact reviewed head and both accepted pull request checks. Verify
   `sweep-scope` came from the trusted `main` workflow on `pull_request_target`. Record its accepted skip for an
   ordinary job branch. When it runs for a sweep or triage branch, verify that the guard executes base code and
   reads the exact pull request head as data. Keep this evidence separate from the later group skip.
   [GitHub workflow source and security](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
4. Submit both through [the native queue procedure](../.agents/skills/resume/references/herdr-job.md#deliver-through-the-native-merge-queue)
   without a local reservation. Retain both job worklogs showing how the jobs submitted. Record a GitHub
   observation showing both entry IDs live at the same time. Retain both issued admission receipts alongside their
   GitHub entry IDs. Match each entry to its pull request, reviewed head and GitHub timeline addition event. Record
   both distinct synthetic group revisions and their `merge_group` runs. For each group, require
   an accepted `test` and an accepted, runner-free `sweep-scope` skip
   on that group's revision. Record run and job links and conclusions for every job; record actual runner labels and images for each
   job that ran, which on `suites=inert` or `suites=notes` are `reach`, `docs_check` and `test`, with every shard job's conclusion `skipped`,
   and on `suites=full` are `reach`, all eight shard jobs and `test`, a merge group on `suites=full` always running both
   Windows shards; require GitHub-hosted runners for all executed jobs and retain the successful Windows hook step on the group that reaches it.
   [Merge group workflow event](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#merge_group) ·
   [Workflow job evidence](https://docs.github.com/en/rest/actions/workflow-jobs#list-jobs-for-a-workflow-run)
5. Use the recorded entries and admission receipts to confirm both exact merges. Retain the numbered pull requests,
   literal reviewed heads, GitHub merge times and full squash commit IDs from the status receipts.
6. Run a maintainer-controlled failure probe under the same protections. Use reviewed probe changes that pass
   their required pull request checks. Arrange for the predecessor's synthetic group to fail its reached Windows
   lane and queue a documentation-only successor behind it. Keep the `pull_request_target` workflow bound to
   trusted base code. Record the failing Windows run, the failed `test`, and the timeline reason and exact-entry
   status confirming eviction. Verify the failed pull request stays unmerged and has no replacement entry or
   automatic resubmission. Confirm GitHub rebuilds the successor without the failed changes. Require the rebuilt
   group's own accepted `test` and `sweep-scope` before recording the successor's exact squash merge. Verify its
   landed change excludes the failed predecessor.
   [GitHub removal reasons](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/merging-a-pull-request-with-a-merge-queue#understanding-why-your-pull-request-was-removed-from-the-merge-queue)

Stop publication and private retirement if any prerequisite or proof is missing, failed or inconclusive. An
expected eviction counts only with the failure and readback evidence in step 6.

## What the local service owns

### Linux runner

When installed after the gates below, the singleton Linux service owns container `fabraik-ci-linux` on the existing
`fabraik-ci` network. It invokes Bash at `%h/.local/lib/fabraik-ci-linux/run-linux.sh` with no arguments. The entry
point uses host `gh` authentication for a fresh just-in-time (JIT) request to
`POST /repos/zaingulel/fabraik/actions/runners/generate-jitconfig`, group `1`, with
`X-GitHub-Api-Version: 2026-03-10`, a unique `fabraik-laptop-linux-<uuid>` name and the four Linux route labels.
The request has a 60-second timeout and needs
[repository administration permission](https://docs.github.com/en/rest/actions/self-hosted-runners#create-configuration-for-a-just-in-time-runner-for-a-repository).

Failed registration, malformed or missing configuration, an empty string, whitespace or control characters refuse
startup with a fixed advisory. The provider response is not printed. The accepted opaque value is exported as
`ACTIONS_RUNNER_INPUT_JITCONFIG`; Docker receives only that environment variable's name in its argument list.
No host credential file or Docker socket enters the container. The pinned image's default runner command is retained.
The launch uses `--rm`, `--pull=never` and `--init`, with no mount, published port, device or added capability.
Before registration, at most two local Docker reads, each bounded at 60 seconds, check the pinned image identity
and container state. A missing or mismatched image, unreadable container listing or exact occupied name
`fabraik-ci-linux` refuses registration; near-match names are allowed. An occupied name needs investigation, with
no forced removal. These checks do not reserve the image or name, so a later race can still fail Docker after
registration.

GitHub's [JIT contract](https://docs.github.com/en/actions/reference/security/secure-use#using-just-in-time-runners)
permits at most one job per registration. Each completed container is discarded and the service requests a fresh
registration on restart. Effective isolation and clean execution still need native proof; containers share the host
kernel. The service restarts after 10 seconds, with at most ten starts in 600 seconds. Startup has no systemd timeout;
stopping uses `docker stop -t 30` inside a 60-second service stop timeout. The service starts at every login;
[Runner lifecycle](#runner-lifecycle) owns that enablement and the on-demand use of the Windows service and the Mac
agent.

### Windows guest

When installed after the gates below, the Windows service owns one container `fabraik-ci-windows`, its runtime directory,
its independent `golden` and disposable `job` storage, and network `fabraik-ci`. Each attempt removes the previous
owned job copy and reflink-copies the golden before boot. It requests a fresh JIT configuration from
`POST /repos/zaingulel/fabraik/actions/runners/generate-jitconfig`, group `1`, with a unique
`fabraik-laptop-windows-<uuid>` name and the four route labels. Host `gh` authentication stays on the host.
The request requires [repository administration permission](https://docs.github.com/en/rest/actions/self-hosted-runners#create-configuration-for-a-just-in-time-runner-for-a-repository).

The template unlinks its own `jit` and `jit.new` before registration, uses a `0700` runtime directory and creates a
`0600` registration file under `umask 077`. This ensures a private file mode even when systemd reuses a correctly owned
directory containing an existing file: truncation alone would retain that file's permissions.
[systemd's runtime-directory contract](https://raw.githubusercontent.com/systemd/systemd/main/man/systemd.exec.xml)
provides normal directory disposal when the service stops. The template publishes only a successful, nonempty string
through an atomic rename. A failed request stops startup; systemd's existing restart limits apply. The guest sees the
runtime share read-only, with no host credential or Docker socket mount. GitHub's
[JIT contract](https://docs.github.com/en/actions/reference/security/secure-use#using-just-in-time-runners) permits
at most one job per registration. Clean-disk reuse and effective isolation still need the live proofs below.

The golden is the stopped recovery baseline of one independently installed Fabraik Windows 11 machine. Its
[limited startup task](../.github/ci-runner/windows/provision.ps1), `fabraik-ci-job`, runs
[run-job.ps1](../.github/ci-runner/windows/run-job.ps1) as standard `ci`, consumes the opaque registration and shuts
down unconditionally. The [first-logon batch file](../.github/ci-runner/windows/install.bat) starts nothing;
preparation is manual after Windows Update succeeds. Use a separate disk, firmware and account profile for Fabraik.
Preserve the existing project's running guest, services, storage, tags and rules.

Windows installation and every Windows job launch use media access control (MAC) address `02:FA:B0:00:02:09` and universally unique
identifier (UUID) `89045be6-2fe9-4cbd-a9a5-93c61f9c0209`. Preserve all Fabraik firmware and storage sidecars across
serial resets of this same machine. Read back its machine security identifier (SID), UUID, MAC and firmware identity
across resets; changing only a MAC would not establish independent Windows identity. The golden is not a deployment
image for additional machines. A second machine needs its own installation or a properly generalized image under
[Microsoft's duplication policy](https://learn.microsoft.com/en-us/troubleshoot/windows-server/setup-upgrade-and-drivers/windows-installations-disk-duplication).

### macOS machine

When installed after the gates below, the launch agent `com.fabraik.ci-macos` on the Mac owns one Tart machine,
`fabraik-ci-macos-job`, an Apple File System (APFS) clone of the stopped golden `fabraik-ci-macos-golden`. The agent
runs Bash at `$HOME/Developer/fabraik-ci-macos/run-macos.sh` with no arguments. `KeepAlive` starts the launcher and
restarts it after each cycle, `ThrottleInterval` spaces the starts 60 seconds apart and `ExitTimeOut` gives a stop 120
seconds. The agent has no `RunAtLoad` and is never placed in `~/Library/LaunchAgents/`, so only a session loads it, as
[Runner lifecycle](#runner-lifecycle) says. Per cycle the launcher, in order:

1. Refuses below 60 gibibytes (GiB) free under `~/.tart`, or when the golden is absent. It deletes a leftover job
   machine before cloning.
2. Reads the fine-grained GitHub token from the login keychain item with service `fabraik-ci-macos` and account
   `github`, which only the launcher reads; the token never enters the guest. Reading it makes no GitHub request.
3. Clones the golden, boots the clone with
   `tart run --no-graphics --no-audio --no-clipboard --net-softnet-block=@host,224.0.0.0/4` and waits up to 300
   seconds for the guest agent. Tart's agent wait can end early with `RPC timed out before completing` while the guest
   agent starts, so the launcher repeats it, up to 30 times within those 300 seconds. A machine that does not answer
   is torn down before any registration, so it spends no token call and leaves no unused registration.
4. Makes a fresh JIT request to `POST /repos/zaingulel/fabraik/actions/runners/generate-jitconfig`, group `1`, with
   `X-GitHub-Api-Version: 2026-03-10`, a unique `fabraik-mac-macos-<uuid>` name and the four macOS route labels. It
   sends the token to `curl` on standard input, never in an argument. The request has a 60-second timeout and needs
   [repository administration permission](https://docs.github.com/en/rest/actions/self-hosted-runners#create-configuration-for-a-just-in-time-runner-for-a-repository).
   Failed registration, an empty value, whitespace or control characters end the cycle with a fixed advisory once the
   job machine is torn down, and the provider response is not printed.
5. Hands the registration to `tart exec` on standard input. The guest starts the runner's listener,
   `/Users/ci/actions-runner/bin/Runner.Listener run`, directly as standard user `ci`, because the runner's `run.sh`
   exits 0 for a listener that rejected its registration. The registration reaches the guest only as that input,
   never on disk or in an argument. Guest output is discarded.
6. Stops and deletes the job machine. A failed boot, a failed registration or a listener that ends non-zero prints a
   fixed advisory; the next cycle starts a fresh machine.

Each flag closes one exposure. The default audio device attaches the host microphone and the default console attaches
a clipboard share, so `--no-audio` and `--no-clipboard` turn them off, and no `--dir` share gives the guest only its
own disk. These two claims rest on the pinned flags and Tart's source, not on a guest observation.
[Softnet](https://github.com/cirruslabs/softnet) forwards only Address Resolution Protocol (ARP) and IPv4 from the
guest's own addresses. By default it admits globally routable IPv4 destinations, which include multicast
`224.0.0.0/4`, and denies private, carrier-grade network address translation (CGNAT, which holds Tailscale) and
link-local destinations; IPv6 is dropped (Softnet's source, not observed). `--net-softnet-block=@host,224.0.0.0/4`
adds the host and multicast to that filter, so the guest cannot reach the host's multicast DNS on the bridge, matching
the Linux fence, which drops `224.0.0.0/4`. Blocking the host also blocks Domain Name System (DNS) through the
gateway, so the golden sets static public resolvers `1.1.1.1` and `1.0.0.1`. The guest reaches every public address,
as the Linux fence allows. Softnet needs root, so the Mac holds one sudoers rule that permits only
`/usr/local/bin/softnet`, installed under the preflight below.

The golden's `ci` user is standard, with no administrator group and no `sudo`, and the administrator password is
rotated, so a job cannot replace the guest agent that host-side `tart` talks to. GitHub's
[JIT contract](https://docs.github.com/en/actions/reference/security/secure-use#using-just-in-time-runners)
permits at most one job per registration, and the job machine is deleted after it. A stop of the agent cancels the
launcher's outstanding wait, stops the machine and deletes it before the launcher exits, within `ExitTimeOut`. The
golden is never booted after its build. Effective isolation still needs the live proofs below.

## Resource budget and shared network

Linux supplies one slot capped at two host central processing unit (CPU) equivalents and Windows one capped at four,
six together. Windows has four virtual processors matching its four-CPU host quota, and 8 GiB of guest
memory. The Mac is a separate host: it runs one machine of 4 virtual processors and 6 GiB only while a session has
loaded the agent, with a 60 GiB free-space floor, and takes nothing from the laptop's six CPUs.

| Job container | CPU cap | Memory / additional swap | Process limit | Other restrictions |
|---|---|---|---|---|
| Linux | 2 | 6 GiB / none | 8192 | 2 GiB shared memory, user `pwuser`, all capabilities dropped, `no-new-privileges` |
| Windows | 4 | 10 GiB / none | 2048 | Only the service's six listed capabilities, `no-new-privileges` |

Matching jobs queue behind each singleton. With all three personal routes selected, a ready private
same-repository pull request uses separate Linux registrations for `reach`, the quality shards, the Linux installed shards
and final `test`. The two macOS installed shards queue on the one Mac host, each in its own fresh Tart guest that the launcher clones for that job and deletes after it (`.github/ci-runner/macos/run-macos.sh`). When the Windows jobs run, each Windows
shard takes its own Windows guest boot, and the hook-test step shares the second shard's boot. The private routes keep
their singleton labels, so a lane's two shards queue one after the other on a single private runner. `reach` takes the
first Linux registration because the quality shards and the Linux installed shards all wait for it. Run ordinary local suites separately from occupied Fabraik CI slots; the
[local-suite allocation](#bound-ordinary-local-suites) below governs their test-file workers.

The generated `test:scripts` command inside the Windows `existing-manual` child suite stays at two test files at once:
with the installed suite's outer limit at two throughout, that command at four measured slower on a Windows 11
stand-in machine with four logical processors (median 210 s against 187 s over three runs each). No antivirus
exclusion is configured: on that stand-in with real-time protection on, scanning summed to about 30 s in a run of about
5 minutes. The guest's own figure is unmeasured, because its `ci` user cannot elevate and the golden is
never booted.

Linux reuses the existing Fabraik bridge and fence unchanged. The network uses bridge `br-fbci`, subnet
`172.30.98.0/24`, disabled container-to-container communication and disabled Internet Protocol version 6 (IPv6).
No ports are published. The raw-table chain `fabraik-ci-fence` denies private, link-local, Tailscale, multicast and
broadcast destinations, with only User Datagram Protocol (UDP) port 53 to resolver `172.17.0.1` excepted. That source policy is a proposed
fence, not proof of the live host's topology, privileged firewall state or effective network denial.

## Bound ordinary local suites

The [package commands](../package.json) route `npm test` through `npm run test:scripts`, which composes the installed
layout from `src/` in a temporary copy of the checkout with `scripts/gates/candidate.mjs` and there runs the full
`scripts/lib/*.test.mjs` selection with `--test-concurrency=2`. Freshly generated package commands receive this
default; existing customer-owned scripts retain their values under the [installer's ownership rules](INSTALL.md#what-it-writes).

[Node's test-file limit](https://nodejs.org/download/release/latest-jod/docs/api/cli.html#--test-concurrency) applies
to each invocation. With the default process isolation, it permits at most two concurrent test-file child processes.
It imposes no global limit across independent commands or subprocesses a test starts. The installed suite's outer
limit of two can run two child suites, each with its own two-file limit. These limits preserve the full test selection;
they guarantee neither a CPU quota nor a temperature. Container CPU quotas remain the separate allocation above.

To verify representative overlap with another project's local suite:

1. Read back running and queued jobs, available resources, and the other session's ready state, worktree and exact
   command. An active container or idle runner registration does not establish concurrent test work. Keep ordinary
   suites separate from occupied Fabraik CI slots and leave services and Windows jobs unchanged.
2. Arm existing operating-system observers before starting the commands. Capture baseline, at least three observations
   during their common execution window, and completion. Use `ps -eo pid,ppid,etimes,pcpu,comm --forest` for process
   relationships, native `top` in command-name mode with its second frame for interval CPU, `docker stats --no-stream`
   with only container name, CPU and memory fields, and `sensors` for temperature. Inspect arguments only for launch-record
   process IDs and their confirmed descendants; exclude unrelated processes and redact credentials or opaque configuration.
3. Run `node scripts/run-log.mjs concurrent-resource-sample -- npm test` once while the other session owns its confirmed
   command. Identify Fabraik's npm-launched Node runner and direct test-file workers separately from deeper subprocesses.
   At least one common-window observation must show two live Fabraik file workers and actual workers from the other suite.
4. Retain Coordinated Universal Time (UTC) start/end, commit and tree state, versions, raw output, both suites' test totals
   and exit codes, and CPU temperature (`Tctl`). Report sampled worker counts and resource ranges, not continuous peaks.
   Keep raw evidence in the job worklog and results in delivery evidence. Missing overlap requires rescheduling; missing
   temperature readings leave an evidence gap to resolve. A sample alone establishes no temperature improvement.

## Preserve the golden and wrapper image

Retain the stopped baseline's script and installer hashes, clean-state audit, identity observations, provisioning
log, Windows build and maintenance records in the personal guide, with the actual activation and entitlement status.
A golden refresh repeats the preparation and native validation below. Resetting the job disk discards updates made
only inside a job, so those changes cannot be claimed as maintained golden state. Never boot the golden itself on
the network. Boot only its disposable job copy. Maintain Fabraik's baseline separately from the existing project.

Every Windows Docker launch pins immutable wrapper image
`sha256:bbd29496d458242d704b03bf9712212d45ad858d5745bb24be1a7f9c85d97392`.
Its Fabraik retention reference is
`fabraik-ci-windows:sha256-bbd29496d458242d704b03bf9712212d45ad858d5745bb24be1a7f9c85d97392`.
Create it only during gated installation. Docker's [tag](https://docs.docker.com/reference/cli/docker/image/tag/)
creates another reference to the existing image and shares immutable layers with the existing project's reference.
Preserve Fabraik's reference while the service pins the ID, including when stopped. A tag does not protect against
explicit removal or broad pruning. Replacing the other project's image gives no permission to delete or retarget
Fabraik's reference.

For a reviewed image update, create and verify a separate Fabraik reference for the new reviewed ID before changing
the service. Keep the previous reference until its rollback requirement is resolved. If the reference is missing but
the exact reviewed ID remains, recreate only the same reference through the gated native operation. If the ID is
missing or the reference differs, stop local startup, use hosted recovery and return restoration or updating for review.
Do not select the other project's newer tag or silently build a substitute.

## Preserve the Linux image

The Linux entry point pins image ID
`sha256:d3eb1fbee6527e1a635c3bb270715efe9d0e55a00cb7bfa9268204638ea88540`.
Its Fabraik retention reference is
`fabraik-ci-linux:sha256-d3eb1fbee6527e1a635c3bb270715efe9d0e55a00cb7bfa9268204638ea88540`.
This identifies an observed local image without establishing registry or build provenance. The existing project owns
its recipe. Leave its Dockerfile, mutable tag, image references and services alone.

The reviewed image contains Node 26.13.0 and `libatomic1`; [the workflow](../.github/workflows/tests.yml) selects
the job runtime through [`actions/setup-node`](https://github.com/actions/setup-node/blob/v6/README.md), which can
download Node into the runner's tool cache. A rollback must preserve the required runtime dependencies and a
Node selection compatible with the reviewed image.

Self-hosted quality obtains pinned, checksum-verified jq in ordinary job temporary storage through
[the workflow setup](../.github/workflows/tests.yml); the immutable image stays unchanged. A transfer or integrity
failure stops quality; use hosted recovery. Deliberate jq updates review the workflow URL and digest together with
the existing tests.

Before setup, assign `fabraik_linux_image_id` and `fabraik_linux_image_ref` to those exact values and inspect both
with `docker image inspect --format '{{.Id}}'`. The exact ID must exist, and an existing reference must resolve to
that ID. Only if the reference is absent and the exact ID exists may gated setup run
`docker image tag "$fabraik_linux_image_id" "$fabraik_linux_image_ref"`. Read back both identities before startup.
A missing ID, conflicting reference or unreadable result stops setup and requires hosted recovery, without
retargeting a reference, pulling a substitute or rebuilding the image.

A reviewed replacement gets its own immutable ID and retention reference before the entry point changes. Retain
the previous reference until rollback is settled, including while the service is stopped. A retention tag shares
existing layers; it does not protect against explicit removal or broad pruning.

## Prepare and commission the Linux runner

Source pins and the actual-entry-point tests establish reviewed bytes and command wiring. They do not establish
installed isolation, GitHub CLI parsing of a real response, effective quotas or a passing laptop workflow.
Record native observations through `node scripts/run-log.mjs`; keep only safe identifiers, selected fields and
exit codes in the personal guide. Do not retain registration contents or credentials.

1. Inspect the proposed user unit at `%h/.config/systemd/user/fabraik-ci-linux.service` and entry point at
   `%h/.local/lib/fabraik-ci-linux/run-linux.sh` before writes. Unexpected contents stop setup. Recheck memory and
   disk for both slots, the image ID/reference above, effective privileged fence rules, bridge options and IPv6
   state. Reuse the existing `fabraik-ci` network and fence without modifying them. Complete independent security
   review and obtain explicit owner sign-off for the exact targets and probe operations before native changes or
   real registration. Unavailable inspection or inadequate resources stops setup.
2. Prove limits first with disposable unregistered containers using the pinned image, network `none` and an inert
   entry point. Observe actual CPU, memory, swap and process cgroup limits, non-root identity, zero capability
   bounding set, `NoNewPrivs=1` and no mounts. Disposable controls omit each restriction; the user control explicitly
   selects root because omitting `--user` retains the image's `pwuser`. A harmless temporary sentinel mount checks
   the no-mount observer. Repeat with reviewed settings. Apply and verify the Windows four-CPU cap and its four matching
   guest processors under the same sign-off; do not uncap the live guest as a negative control.
3. Before installation, prove Linux network confinement with the reviewed trusted host-process bypass control and
   the pinned, unregistered container on the existing Fabraik bridge. Establish material equivalence through
   actual namespace, route and effective-policy observations; require bypass red, fenced green, repeated bypass
   mutation and restored green. Use reachable owned host, private, Tailscale, peer and IPv6 controls before and
   after denial. Where no IPv4 link-local endpoint exists, require successful bounded emission and uniquely
   attributed matching DROP/jump counter changes; timeout alone proves nothing. Retain public Hypertext Transfer
   Protocol Secure (HTTPS) and Domain Name System (DNS) controls and stop on unavailable or ambiguous evidence.
   Never modify the firewall, bridge or addresses. Install only the reviewed unit and entry point, compare
   installed/source hashes, run `systemd-analyze --user verify`, and repeat applied restrictions through the
   approved native operation.
4. Before real job consumption, exercise failed host authentication against the fixed endpoint and verify that no
   container starts, without exposing the credential or response. The entry-point wire tests cover failure, empty
   and hostile output; the official CLI supplies JSON parsing. Verify a marker in disposable container A is absent
   in fresh container B. Attribute at-most-one-job behavior to GitHub's JIT contract, supplemented by distinct
   observed runner identities and consumed-registration removal where observable. Do not retain or replay consumed
   configuration, or use an active registration in a negative control.
5. After source review and authorized publication, compare hosted, laptop, outage and hosted recovery with fresh
   supported pull-request events on identical head, base and merge identities. Observe the draft control without a
   required `test`; then record ready `reach`, the quality shards, the Linux installed shards and final `test`, each on a distinct
   JIT registration. Keep the Windows route unchanged and compare actual pass/fail/skip counts. Stop Linux while
   idle, observe queued or non-successful required work, cancel if needed, select hosted and require every lane and
   the final gate to pass on that same candidate. Restore laptop only after all proofs pass and recheck the existing
   project's operation. Candidate movement or unexplained result differences stops the affected comparison.

The Linux route's activation and these live results remain unverified until the corresponding evidence is recorded.

## Prepare and commission the guest

This section commissions the independent Windows guest and golden. Source hashes protect reviewed bytes. They do
not prove Windows parsing, account state, clean resets or network isolation. Record every executed check through
`node scripts/run-log.mjs` where runnable; preserve native guest exit
codes and safe observations separately. Unknown or failed evidence stops the affected step. Keep personal paths and
actual host installation records in the personal guide, creating its Fabraik entry only after those paths are verified.

### Establish the host boundary

1. Recheck available memory and disk against the budget above. Prove the chosen UUID/MAC differ from existing guests
   and the bridge/subnet are unused. Inspect the effective privileged Internet Protocol version 4 (IPv4) raw-table rules, IPv6 configuration and
   resolver/topology compatibility. Unavailable privileged inspection, collisions or inadequate resources stop setup.
   Complete independent security review and obtain explicit owner sign-off for the concrete configuration before
   installation, registration or boot. This operation grants no push authorization.
2. Inspect every proposed Fabraik target before creating it; unexpected content stops setup. Create the empty state
   root, apply `chattr +C` before creating children, and require `lsattr -d` to show `C`. Create `media`, `oem`, `build` and
   `log` as their steps require; verify each created directory inherits `C`. This Btrfs
   no-copy-on-write attribute must match the wrapper's raw disk so `cp --reflink=always` can reset it. Do not retrofit
   a populated tree or silently fall back to a full copy. Leave `golden` and `job` absent until promotion and reset.
3. Install only the reviewed Fabraik service and fence section through the reviewed host firewall mechanism,
   preserving all other chains. Create the independent network with the settings above. Verify effective IPv4 denial
   and disabled IPv6 before Windows boot. Use a disposable non-Windows probe to test private, host, Tailscale and
   other-container destinations with a reachable public control. Inspect the actual container/network settings;
   a source fence alone is not evidence. Confirm the existing project remains operational.
4. Assign `fabraik_image_id` and `fabraik_image_ref` to the exact ID and reference above. Inspect both with
   `docker image inspect --format '{{.Id}}'`. The ID must exist; an existing reference must resolve to that ID. If only
   the reference is absent, run `docker image tag "$fabraik_image_id" "$fabraik_image_ref"`. Read back both and compare
   with the service's literal ID, recording the results. Missing or mismatched readback blocks startup without
   overwriting a conflicting reference. [Docker image inspection](https://docs.docker.com/reference/cli/docker/image/inspect/)
   supplies the identity observation. Verify the installed unit with `systemd-analyze --user verify` before starting it.

### Retain and verify the installation inputs

Reuse the cached installation media and installers, never an existing guest disk. Retain the Windows 11 ISO
independently under Fabraik's `media` directory without writing the cached source. Its Secure Hash Algorithm
256-bit (SHA-256) digest must be
`d141f6030fed50f75e2b03e1eb2e53646c4b21e5386047cb860af5223f102a32` before boot.

Extract the runner, Git and PowerShell installers from an unstarted container of the pinned wrapper into Fabraik's `oem` directory. Download the Node archive into the same directory from `https://nodejs.org/dist/v26.13.1/node-v26.13.1-win-x64.zip`; the wrapper does not carry it. The expected digests are the reviewed recipe's independent literals, and the Node archive's is the one `https://nodejs.org/dist/v26.13.1/SHASUMS256.txt` lists:

| Installer | SHA-256 |
|---|---|
| `actions-runner-win-x64-2.338.0.zip` | `f48e0750a21812bca5f82de5f7f5aeae71abee647fab5a582f1742d07eba455f` |
| `Git-2.56.0.2-64-bit.exe` | `52188f917b378f00c70ec136bcf090005f30d44fbc4eba0bce759cc6592d60f6` |
| `PowerShell-7.6.6-win-x64.msi` | `958838ff55091e1c8705d89efed0cc7e8245a3a6ef6c0ccfae20015227108ad8` |
| `node-v26.13.1-win-x64.zip` | `e2edda75bfb089654705cf65a13b58933bfd5f57148e8ebda916f58a2474f1f7` |

Before any OEM mount or Windows boot, run receipted `sha256sum --check --strict` against all four retained paths and
these expected values. First prove that command returns nonzero for a deliberately corrupted disposable copy, then
verify the actual inputs pass. Never corrupt cached or real installation inputs. Missing or mismatched files stop
preparation. Copy only the three reviewed Fabraik scripts, `provision.ps1`, `run-job.ps1` and `install.bat`, into the
same directory and compare their hashes with the committed source. Preserve the batch file's carriage-return and
line-feed (CRLF) endings under its scoped [.gitattributes](https://github.com/zaingulel/fabraik/blob/main/.github/ci-runner/windows/.gitattributes); PowerShell
files retain line-feed (LF) endings. Do not copy the wrapper's inherited scripts, Rust or Visual Studio installers.

### Install and seal one Fabraik machine

1. Start container `fabraik-ci-windows-build` using the service's strict launch settings, pinned image ID, fixed
   UUID/MAC and independent network. Mount Fabraik's ISO read-only at `/custom.iso`, its `oem` directory read-only at
   `/oem`, its new `build` directory at `/storage` and its otherwise empty `log` directory writable at `/shared`.
   [Dockur v6.06](https://github.com/dockur/windows/blob/v6.06/readme.md#how-do-i-install-a-custom-image)
   uses the local ISO and [copies OEM files](https://github.com/dockur/windows/blob/v6.06/readme.md#how-do-i-run-a-command-after-installation)
   into `C:\OEM`. Do not alter staging files while the build runs. Require passt; a fallback or failure stops the build,
   without broadening privileges or publishing ports. Use only a temporary loopback console bridge via `docker exec`.
2. Use only the new local installation account, without personal sign-in. Before administrator passwords are
   destroyed, record non-secret presence/absence evidence for every created profile, stored credentials, runner
   registration/checkouts, domain/cloud/workplace joins, remote access and automatic logon. Run `dsregcmd /status`
   in each actual user context: [WorkplaceJoined is per user](https://learn.microsoft.com/en-us/entra/identity/devices/troubleshoot-device-dsregcmd#user-state).
   Unknown or joined state stops sealing. Never dump credentials or firmware variables.
3. Resume Windows updates if paused, install offered updates and reboot until the existing provisioning gate can
   confirm a successful online scan, no required update, no pending restart and no pause. Then run
   `fsutil 8dot3name query C:`, because each Windows shard needs the system volume to make 8.3 short names, as
   [Windows installed run requirements](#windows-installed-run-requirements) says. Where it reports creation disabled on
   `C:` with the registry setting at 2 (per volume), run `fsutil 8dot3name set C: 0`, which changes that volume alone.
   Where the registry setting is 1, which disables creation on every volume, stop and ask the owner, since changing it
   reaches every volume. Immediately before
   provisioning, compare native `Get-FileHash -Algorithm SHA256` results for all three scripts with the committed
   source, and all four guest installers with the table above. Missing, unreadable or mismatched hashes stop the
   operator. These installer and provisioning-script comparisons are manual gates, not executable admission checks
   inside the guest script. Parse both PowerShell scripts using
   `[System.Management.Automation.Language.Parser]::ParseFile` and require zero parser errors.
4. Exercise the preserved script refusal with a temporarily altered guest `run-job.ps1`; the provisioning script must
   refuse before making changes. Restore its exact reviewed bytes and reverify every input immediately before the
   real invocation. Run `powershell -NoProfile -ExecutionPolicy Bypass -File C:\OEM\provision.ps1` only after the
   audit, hashes and update prerequisites pass. Require `script check passed`, `update gate passed`, every named
   `check passed` and final line `provision complete` in `provision.log`, plus graceful shutdown. A container exit
   alone is not success. The script installs Git, PowerShell, the Actions runner and cached Node, creates standard
   `ci` with its batch logon right and limited task, disables remote desktop/automatic logon and randomizes
   administrator passwords without retaining them. It installs no Rust or Visual Studio and adds no Defender exclusion.
5. Close the temporary console bridge. Promote the stopped build folder into the absent golden destination,
   preserving its firmware and sidecars. Read back `C` on the golden directory and raw disk. Prove the service's
   `cp -a --reflink=always` reset succeeds and compare the golden/job disk bytes before launch. Missing attributes,
   copy failure or a mismatch stops acceptance. Record the verified paths in the personal guide and its index.

### Prove native operation and recovery

Start only the reviewed service; it obtains Fabraik's new registration before boot. Verify real standard `ci`
membership, limited scheduled-task identity, runner labels, Windows release, tool versions and symbolic-link
capability. Use `Get-CimInstance Win32_ComputerSystemProduct` and `Get-NetAdapter` to read UUID/MAC and compare the
SID and firmware identity across resets. Run the two Windows installed shards as the `tests` workflow does, composing the installed layout with
`node scripts/gates/candidate.mjs here` and then running the `scripts/integration/*.test.mjs` selection through `node scripts/run-log.mjs suite installed`, and the exact
`Run the hook tests` command on the second shard, on the selected native runner, preserving actual pass/fail/skip counts, the 20 slowest
top-level test lines each full child suite logs (`slowest test`, or `test timings unavailable` when none exist) and
guest exit codes.

Before accepting laptop routing, record every real-boundary proof:

- A contaminating file in job A is absent after reset B.
- Host, private-network, Tailscale and other-container access is blocked with reachable positive controls; writing
  the runtime share is denied. Never weaken the live firewall to construct the proof.
- Missing, malformed and spent JIT configurations accept no job. A failed host registration request boots no guest.
- Stopping the service leaves required Windows jobs pending and never a successful final `test`.

After source review and authorized publication, use a real ready pull request. Run hosted first, then laptop, using
fresh supported pull-request events on identical head, base and merge SHA values. If any revision changes, repeat both
routes on one candidate. Compare both native Windows shards' steps on both routes and exact pass/fail/skip counts;
unexplained skips stop acceptance. Exercise outage and hosted recovery on that same candidate: change
`WINDOWS_TEST_RUNNER` to the hosted route, create a fresh supported event and observe both native Windows shards and the
final gate succeed. Restore laptop only after every proof passes, then recheck the existing project's operation.
Source hashes or another platform's green results cannot substitute for these observations. Close technical acceptance only after every
technical criterion and the actual merged state are verified; keep product activation and entitlement recorded as
pending until evidenced.

## Prepare and commission the Mac

This section commissions the Mac route. Source hashes protect reviewed bytes; they do not prove guest account state,
network isolation or that `launchctl` accepts the agent from a remote session. Record every executed check through
`node scripts/run-log.mjs` and keep personal paths, addresses and installation records in the personal guide. The Mac is
reached from the laptop as the SSH alias `fabraik-mac`. An SSH command's `PATH` does not hold Tart, so every host-side
Tart command below names `/Applications/tart.app/Contents/MacOS/tart` in full; only the launcher, whose agent sets
`PATH`, calls it as `tart`. A boundary counts as proven only when the control context observes a target `reached` and
the secure context observes it `blocked`; a target the control context cannot reach proves nothing and is never counted.

Pinned inputs, each checked by digest or SHA-256 before use:

| Input | Pin |
|---|---|
| Tart 2.41.1, asset `tart.tar.gz` | `e680a734febccfce7d4e910c1f7f13fc3b00f19a181c945e2d746de3214c32c2` |
| Softnet 0.24.1, asset `softnet.tar.gz` | `8ff8ff099c2b5ac1b1128e7999c4a730ac85f486c8a4cb0239eb98432859a0f7` |
| Base image `ghcr.io/cirruslabs/macos-tahoe-base` | `sha256:4aaa751fa7538902d73c767f27a066fc87e83f183069da4e4b5022863abd4c77` |
| Actions runner 2.338.0, `actions-runner-osx-arm64-2.338.0.tar.gz` | `df4cebda25c86a886ed204e49fee63f5c2e7cec5f447b5c98440a826bbdf9df2` |

[Tart's licence](https://tart.run/licensing/) permits internal use. Softnet needs macOS 26 and root. The base image
is a 26.4 GB download with a 50 GB disk, an `admin` account with passwordless `sudo`, Homebrew and a guest agent that
runs commands as `admin`.

### Owner steps on the Mac

1. Free disk space until `df -h ~` shows at least 110 GiB available: the 50 GB image unpack plus the 60 GiB floor.
2. Add a laptop SSH alias `fabraik-mac` for the Mac's Tailscale address, with key authentication that needs no
   prompt, so receipts carry no address and sessions can start and stop the runner.
3. Install the verified `softnet` as `root:wheel 0755` at `/usr/local/bin/softnet`. Before any sudoers change,
   `ls -ldeO / /usr /usr/local /usr/local/bin /usr/local/bin/softnet` must show every entry owned by root, with no
   group or other write bit, no access control list entry and no symlink, and `realpath /usr/local/bin/softnet` must
   print `/usr/local/bin/softnet`; any failure stops setup. Then install `/etc/sudoers.d/fabraik-softnet` (`0440`,
   checked with `visudo -cf`) holding `<your user> ALL=(root) NOPASSWD: /usr/local/bin/softnet` and confirm it with
   `sudo -n -l /usr/local/bin/softnet`. The rule lets any process running as the owner start Softnet as root with
   arbitrary arguments; the preflight keeps the permitted executable from being replaced.
4. After review, create a fine-grained token for repository `zaingulel/fabraik` only, with permission
   "Administration: Read and write" and a 90-day expiry, and store it with
   `security add-generic-password -s fabraik-ci-macos -a github -w`, typing it at the prompt and never pasting it into
   chat. Anyone able to run a process as the owner can read it from the login keychain without a prompt.
5. Give sign-off on the isolation boundary above and on the variable change below.
6. Stay logged in to the Mac whenever it should serve jobs; sessions load the agent only while they need it.

### Install Tart and record a red baseline

Over SSH, download `tart.tar.gz`, compare `openssl dgst -sha256` with the pin and require `tar -tzf` to list only
`LICENSE` and entries under `tart.app/`. Extract only the app with `tar -xzf tart.tar.gz -C /Applications tart.app`,
require `/Applications/tart.app/Contents/MacOS/tart --version` to read 2.41.1, confirm at least 110 GiB free and pull
the pinned base digest with `tart pull`. Record the guest's
`sw_vers -productVersion` and `networksetup -listallnetworkservices`: the guest's network service name is confirmed
only here, and `provision.sh` assumes `Ethernet` and refuses on another name. A guest release newer than the host's stops
setup.

An SSH command's `PATH` holds neither Tart nor Softnet, so the full-path rule above covers Softnet's callers too: a
`tart run` with a Softnet flag runs under `PATH=/usr/local/bin:$PATH`, because Tart finds `softnet` on `PATH`. The
launch agent sets its own `PATH`.

Run the probe below as `admin` in two contexts, each on a fresh clone of the base. A probe clone and its empty share
folder are deleted afterwards.

- **Control context**: `tart run --no-graphics --dir=probe:<empty temporary folder> <clone>`, Tart's default network,
  audio and clipboard plus one empty share. `control` must exit 0, so every target is reachable here; replace a target
  it does not reach and repeat. `secure` in this context must exit non-zero: the red for the launch-flag claims.
- **Secure context**: `tart run` with the launcher flags. Before the golden exists, `secure` must exit non-zero with
  `blocked public-https` (no static DNS yet), `reached admin-group` and `reached sudo`: the red for the golden claims.
  Its network and share lines read `blocked`.

The probe takes the mode (`control` or `secure`), the host's local network address, its Tailscale address, another
local-network device's address, a Transmission Control Protocol (TCP) port that device answers on from the Mac, and
the Mac's multicast DNS name, the output of `scutil --get LocalHostName` followed by `.local`. The control context must
read `reached host-mdns` like every other target, so an unreached `host-mdns` makes `control` exit non-zero; correct
the name and repeat the control run before any secure reading counts. The row sends its own multicast DNS query rather than asking the system resolver, which can answer from a host announcement it cached without sending anything, and only an IPv4 address line counts as an answer, since `dig +short` prints its timeout message on standard output. In `control` mode the exit status counts targets not reached; in `secure` mode it counts lines that differ from the
secure expectation (public HTTPS reached, everything else blocked); a missing gateway counts in both, so a failed
command never reads as isolation. Audio, clipboard and IPv6 are not probed. Personal addresses stay in the personal
guide and the receipts.

Paste the following block into the terminal you run `ssh` from. It saves the
probe as the file `probe` in the current folder, which the command after it sends to the machine.

```sh
cat > probe <<'PROBE'
mode=$1; shift; f=0
obs() { n=$1; want=$2; shift 2
  if "$@" >/dev/null 2>&1; then got=reached; else got=blocked; fi
  echo "$got $n"
  if [ "$mode" = control ]; then [ "$got" = reached ] || f=$((f+1)); else [ "$got" = "$want" ] || f=$((f+1)); fi
}
obs public-https reached curl -fsS -o /dev/null --max-time 10 https://api.github.com/zen
gw=$(/sbin/route -n get default 2>/dev/null | awk '/gateway:/ {print $2}')
[ -n "$gw" ] || { echo "missing gateway"; f=$((f+1)); }
obs host-gateway-ssh blocked nc -z -G 5 "$gw" 22
obs host-lan-ssh blocked nc -z -G 5 "$1" 22
obs host-tailscale blocked nc -z -G 5 "$2" 22
obs lan-device blocked nc -z -G 5 "$3" "$4"
obs host-mdns blocked /bin/sh -c 'dig +short +time=3 +tries=1 @224.0.0.251 -p 5353 "$0" A | grep -Eq "^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$"' "$5"
obs shares blocked test -e '/Volumes/My Shared Files'
obs admin-group blocked /bin/sh -c 'id -Gn | tr " " "\n" | grep -qx admin'
obs sudo blocked sudo -n true
exit "$f"
PROBE
```

Send it on standard input: `ssh fabraik-mac '/Applications/tart.app/Contents/MacOS/tart exec -i <vm> /bin/bash -s -- <mode> <args>' < probe`.
The receipt's exit code is the verdict.

### Build the golden

After review and sign-off, over SSH:

1. Clone the base digest to `fabraik-ci-macos-build`, set it to `--cpu 4 --memory 6144`, run it with the launcher flags
   and wait with `tart ip --resolver agent --wait 300`, repeating the wait when it ends with
   `RPC timed out before completing`.
2. Copy `provision.sh` in on `tart exec -i` standard input (`/bin/sh -c 'cat > /tmp/provision.sh'`) and run it as
   `admin` with `/bin/bash` through the same `exec`. It sets static public DNS, downloads the pinned runner and checks
   its SHA-256, creates standard `ci` with a discarded random password, installs the runner under
   `/Users/ci/actions-runner`, rotates the administrator password and its automatic logon, and then refuses unless
   `ci` is not an administrator, `ci` has no `sudo`, the old `admin` password fails, the runner is owned by `ci` and the
   DNS servers read back. Require its final line `provision check passed`.
3. Stop the build machine and rename it to `fabraik-ci-macos-golden`.

If `tart run` fails from an SSH session, the owner runs these steps in Terminal.

### Prove the boundary on fresh golden clones

Run each check through `node scripts/run-log.mjs`, each on a fresh clone, run, exec and delete of the golden:

- Control context (Tart's default network, an empty `--dir` share, as `admin`): `control` exits 0 and `secure` exits
  non-zero. The control context is the native mutation: it removes the network flags, adds a share and runs as an
  administrator.
- Secure context (launcher flags, no share, as `ci` through `/usr/bin/sudo -n -u ci -H` before `/bin/bash`): `secure`
  exits 0.
- Persistence pair: in one clone `ci` creates `/Users/ci/fabraik-marker` and a guest existence check of it exits 0; in
  the next clone from the golden the same check exits 1. The agent answering within 300 seconds proves automatic logon
  survived the password change.
- `printf '{"encoded_jit_config":"x"}' | plutil -extract encoded_jit_config raw -o - -` prints `x`, and
  `tart exec` of a guest command that exits 1 exits 1 and of one that exits 0 exits 0, so the runner's status reaches
  the launcher.
- The launcher's guest command, run as `ci` with a JIT of `x` on standard input, exits non-zero, so a listener that
  rejects its registration reaches the launcher as a failure.

### Install the launcher and agent

Confirm `ssh -o BatchMode=yes -o ConnectTimeout=10 fabraik-mac true` succeeds. Copy `run-macos.sh` and
`com.fabraik.ci-macos.plist` to `~/Developer/fabraik-ci-macos/` with the plist at mode `0644`. Their
`openssl dgst -sha256` must match the committed sources, `plutil -lint` must pass, and `~/Library/LaunchAgents/` must
hold no `com.fabraik.ci-macos.plist`. The plist uses `$HOME` so that no personal path enters the repository.

Until the key is restricted below, these steps read, start and stop the agent with its commands in full:

```sh
ssh -o BatchMode=yes -o ConnectTimeout=10 fabraik-mac 'launchctl print gui/$(id -u)/com.fabraik.ci-macos >/dev/null'
ssh -o BatchMode=yes -o ConnectTimeout=10 fabraik-mac 'launchctl bootstrap gui/$(id -u) "$HOME/Developer/fabraik-ci-macos/com.fabraik.ci-macos.plist"'
ssh -o BatchMode=yes -o ConnectTimeout=10 fabraik-mac 'launchctl bootout gui/$(id -u)/com.fabraik.ci-macos'
```

Whether `launchctl bootstrap` into the graphical user domain works from an SSH session is confirmed only at
commissioning and never assumed. `launchctl bootout` returns before the launcher's teardown ends: the agent unloads and
the job machine is deleted seconds later, so the full stop command does not wait:

1. Run the start command, approving the background item if macOS asks, and read back one online
   `fabraik-mac-macos-*` runner and an empty launcher log:

   ```sh
   gh api --paginate 'repos/zaingulel/fabraik/actions/runners?per_page=100' --jq '.runners[] | select(any(.labels[]; .name == "fabraik-mac-macos")) | [.name, .status] | @tsv'
   ```

2. With that runner idle, run the full stop command, then repeat the state read until it exits non-zero, for at most
   130 seconds. After that, `tart list --source local --quiet` must hold no `fabraik-ci-macos-job` line and the log must
   still be empty: the live proof that a stop ends the idle wait and deletes the machine. Then start the agent again and
   read the runner online.

A start that does not read back, a leftover machine or a teardown still running after 130 seconds stops commissioning
and returns it to review.

### Restrict the laptop's key

Once the read-backs above pass, the laptop's key is limited to the four commands of
[Runner lifecycle](#runner-lifecycle). The session asks the owner before this step and says that the owner's own full
access then needs a different route, which the owner chooses: at the Mac itself, or a separate key with a passphrase
the laptop's agent does not cache.

1. Copy `lifecycle.sh` to `~/Developer/fabraik-ci-macos/lifecycle.sh`; its `openssl dgst -sha256` must match the
   committed source.
2. In the Mac's `~/.ssh/authorized_keys`, replace the laptop key's line with
   `restrict,command="/bin/bash /Users/<you>/Developer/fabraik-ci-macos/lifecycle.sh" <the same key>`, the real home
   path filled in on the Mac only.
3. Read back: `ssh fabraik-mac state` exits 0 or 1, `ssh fabraik-mac machines` lists the golden, and
   `ssh fabraik-mac true` and `ssh fabraik-mac 'state; id'` both exit 2 with
   `fabraik-mac runs only state, start, stop or machines.` on standard error.

The forced command runs in place of whatever the laptop asks for: `lifecycle.sh` reads the request from
`SSH_ORIGINAL_COMMAND`, runs one fixed command for exactly `state`, `start`, `stop` or `machines`, and refuses every
other value, the empty one included, with exit 2 and nothing run. From here every commissioning command in this
section, a golden refresh included, needs the owner's full access, since the laptop's key no longer has it.

### Activate the route

Activation needs the owner's sign-off, an online runner and the read-backs above, in that order. Only then:

```sh
gh variable set MACOS_TEST_RUNNER --body mac --repo zaingulel/fabraik
gh variable list --repo zaingulel/fabraik --json name,value --jq '.[] | select(.name == "MACOS_TEST_RUNNER") | .value'
```

The read-back must print `mac`. Run a ready pull request on the Mac route and require both macOS installed shards to
succeed on a `fabraik-mac-macos-*` runner within 15 minutes with the launcher log still empty; a job that needs more
resources, or more time, returns to review or to hosted recovery. With the Mac asleep, the session's state read exits
255, the owner is told in plain words and the macOS job stays `queued` with `test` not `success`; after waking, the
session starts the agent and the job runs. Billing usage for the first full day after merge should show no macOS
Actions quantity for fabraik; the usage endpoint does not state the macOS SKU or its token scope, so fall back to the
billing page.

The Mac route's activation and these live results remain unverified until the corresponding evidence is recorded.

## Runner lifecycle

The Linux service starts at every login, and the Windows service and the Mac agent run only while a session needs
them, because the idle Windows guest and the idle macOS machine keep their memory and processor time while the idle
Linux runner costs almost nothing. The steps below are the routine operation of the commissioned services and agent,
authorized by this section; they install, change or remove no unit, plist, registration, fence or route. They apply
on the laptop that hosts the services, where `systemctl --user cat fabraik-ci-linux.service` succeeds; a session
elsewhere skips them. Each of the three steps below is one command, `node scripts/ci-runners.mjs recover`, `start` or
`stop <machine>...`, pinned by `scripts/lib/ci-runners.test.mjs`. Off the laptop a command prints
`skipped: not the runner laptop` and exits 0, with nothing to do. A usage error exits 2 having run nothing: correct the
call and run it again. Exit 1 means a read failed, was malformed or incomplete, or a start or stop did not read back,
and nothing is stopped on an unknown; each step below says what follows.

The Mac agent's steps run from that same laptop over the SSH alias `fabraik-mac`, whose key runs only these four
commands, as [Restrict the laptop's key](#restrict-the-laptops-key) installs it. The state read exits 0 when the agent
is loaded, 1 when it is not loaded, 255 when the Mac is unreachable and 2 when the Mac refuses the command:

```sh
ssh -o BatchMode=yes -o ConnectTimeout=10 fabraik-mac state
ssh -o BatchMode=yes -o ConnectTimeout=10 fabraik-mac start
ssh -o BatchMode=yes -o ConnectTimeout=10 fabraik-mac stop
ssh -o BatchMode=yes -o ConnectTimeout=10 fabraik-mac machines
```

The second command starts the agent, and the state read must then exit 0. The third stops the agent and returns once
launchd has unloaded it, that is once the launcher has exited, whether after a clean teardown, after its removal
advisory, or by launchd's kill at `ExitTimeOut`. It waits at most 130 seconds and exits non-zero when `bootout` fails or
the agent is still loaded then. The state read must then exit 1, and the fourth command, `machines`, must hold no
`fabraik-ci-macos-job` line: that read is the proof the job machine is gone. A leftover it shows is deleted at the next
start. An unreachable Mac, or a start or stop that does not read back, goes to the owner in plain words (wake or log in
to the Mac, or use hosted recovery), never with registration contents, and the job stays queued.

### Enable the Linux service at login

The Linux unit's `[Install]` section is `WantedBy=default.target`. After installing the reviewed unit under
[Prepare and commission the Linux runner](#prepare-and-commission-the-linux-runner), enable it once:

```sh
systemctl --user daemon-reload
systemctl --user enable fabraik-ci-linux.service
```

`systemctl --user is-enabled fabraik-ci-linux.service` then reads `enabled`. The user service manager starts at the
first login and stops after the last logout, and the runner with it. Lingering stays off:
`loginctl show-user "$USER" -p Linger` reads `Linger=no`, so no runner is online before login or after logout. The
Windows unit has no `[Install]` section, so `systemctl --user is-enabled fabraik-ci-windows.service` reads `static`:
it cannot be enabled and runs only when a session starts it. The Mac plist is never in `~/Library/LaunchAgents/`, so
nothing loads it at login. A login without network can exhaust the Linux start limit, leaving the service `failed`
until the session-start check below starts it.

### Start a stopped service

`systemctl --user is-active <unit>` reads `inactive` or `failed` for a stopped service; `activating` is a start in
progress. Start a stopped service and read its state back, running the first command only when it reads `failed`:

```sh
systemctl --user reset-failed <unit>
systemctl --user start <unit>
systemctl --user is-active <unit>
```

A start that fails, or a service that then reads neither `active` nor `activating`, goes to the owner with its status
and never registration contents; [Outages, updates and hosted recovery](#outages-updates-and-hosted-recovery) owns
the repair.

### Recover stalled checks at session start

At every session start, with the `resume` intake reads where the session runs them, run:

```sh
node scripts/ci-runners.mjs recover
```

The command reads the Linux and Windows service states, the open pull requests, each one's latest test run and that
run's jobs on laptop and Mac labels. Exactly 100 open pull requests is an incomplete read. It looks for each job waiting
for a laptop or Mac runner, `queued`, and each that GitHub ended, `failure` or `cancelled`, after a day queued with no
runner. The label says what serves the job: `fabraik-laptop-linux` is served by `fabraik-ci-linux.service`,
`fabraik-laptop-windows` by `fabraik-ci-windows.service` and `fabraik-mac-macos` by the Mac agent, whose state is read
only when a job waits on it. For each such job:

- If its service or agent is stopped, the command starts it, running `reset-failed` first when the service reads
  `failed`, and reads the state back; a service still starting is left alone. A queued job starts once its runner
  registers.
- For an ended job it also prints `rerun: run <id>`, once per run. It never reruns or watches: GitHub reruns only a
  completed run, and a run can still be waiting on its final `test` job.

What to do on each exit:

- **0**, complete: nothing is stalled, or every stopped service or agent that a job waits on is started. For each
  `rerun: run <id>` line, wait for that run to finish with `gh run watch <id>` as the session's one long wait, then
  run `gh run rerun <id>`, which reruns every job in it. Report each such pull request, job, start and rerun to the
  owner, at work-pick where the session runs `resume`.
- **1**, a read failed, was malformed or incomplete, or a start did not read back: the check is unknown, so report it
  to the owner in plain words with its cause, never as nothing stalled and never with registration contents. A start
  that does not read back goes to the owner with its status; [Outages, updates and hosted
  recovery](#outages-updates-and-hosted-recovery) owns the repair. The command starts nothing when a read fails and
  prints no `rerun:` line.

### Start for a delivery

Before every `node scripts/merge-watch.mjs` of the deliver step, after `gh pr merge --auto`, run:

```sh
node scripts/ci-runners.mjs start
```

The command reads the route variables and the Linux and Windows service states for private delivery. On the
[private same-repository route](#select-a-route), the variables determine which services the jobs use. The
command reads the Mac state only when `MACOS_TEST_RUNNER` reads exactly `mac`. It starts each selected service or
agent that is stopped. Skipped Windows shards leave the started machine idle until the stop check. It
runs `reset-failed` first for a failed service, leaves one already starting alone, and reads each start back. When the
variable read fails, it starts every stopped service and the Mac agent and says so.

What to do on each exit:

- **0**, complete: every needed service or agent is running or starting. Go on to the merge watch.
- **1**, a read failed or was malformed, or a start did not read back: tell the owner in plain words what failed,
  with its cause and never registration contents. After a failed variable read the machines are started anyway, and the
  stop check below turns Windows and the Mac off again once the work has merged. An unreachable Mac, or a start that
  does not read back, goes to the owner as the paragraph above says.

### Stop Windows and the Mac when nothing needs them

A session that started the Windows service, or whose pull request needed it, runs `stop windows` once its merge watch
reports the merge, or before it parks the work; the same holds for the Mac agent and `stop mac`. Name both
machines in one command when both apply:

```sh
node scripts/ci-runners.mjs stop windows mac
```

Sessions use the Windows runner only through pull-request checks, so another session's need shows as an open pull
request, draft or ready, whose latest test run has not completed, since a pull request returned to draft for a repair
keeps its queued jobs, or as a busy runner labelled `fabraik-laptop-windows`; for the Mac the busy label is
`fabraik-mac-macos`. The command judges each named machine on its own label and stops it only when the open pull
requests number fewer than 100, every one's latest test run is `completed`, and no runner with the label is busy. The
Mac agent is stopped with the stop command above and must then read back as not loaded with no
`fabraik-ci-macos-job` machine left. After a stop the command repeats the pull request and run reads once, and starts
the machine again if an open pull request now has a latest run that is missing or not `completed`: a delivery that
read the service as running just before the stop would otherwise wait on a stopped runner.

What to do on each exit:

- **0**, complete: each named machine is off, or is still needed and was left running. Tell the owner in plain words
  about any machine left on and why. Off the laptop it prints `skipped: not the runner laptop` and there is nothing
  to do.
- **1**, a read failed, was malformed or incomplete, or a stop did not read back: nothing is stopped on an unknown, so
  the machine may still be on. Tell the owner in plain words that the Windows or Mac test machine is still on and why.

### Retire the private runners

Complete the [public route proof](#prove-the-public-route) before retiring private delivery. Use the lifecycle
commands while the private repository is still delivering work. Stop on any failed, incomplete or unknown readback.

1. Close private intake and finish outstanding delivery and workflow runs. Record the final private ready pull
   request's exact head, successful `test` and accepted `sweep-scope`. Record complete reads of the private delivery
   queue, open pull requests and workflow runs. Require zero pending private work and no incomplete run.
2. Read every page of runner registrations. Record the status and busy flag for registrations with each of
   `fabraik-laptop-linux`, `fabraik-laptop-windows` and `fabraik-mac-macos`. Require zero busy runners.

   **Terminal**

   ```sh
   gh api --paginate 'repos/zaingulel/fabraik/actions/runners?per_page=100'
   ```

   [GitHub runner registration read](https://docs.github.com/en/rest/actions/self-hosted-runners#list-self-hosted-runners-for-a-repository)
3. During cutover, use the owner's [full access](#restrict-the-laptops-key) to run `launchctl print "gui/$(id -u)"`
   directly as the Mac runner account. Read the service list for `com.fabraik.ci-macos`. Stop retirement if the
   domain read fails or the service state is ambiguous. The restricted SSH `state` exit 1 is advisory because
   the wrapper returns 1 for every failed `launchctl` query.
   [Mac lifecycle wrapper](../.github/ci-runner/macos/lifecycle.sh)

   Run the [guarded stop](#stop-windows-and-the-mac-when-nothing-needs-them) from the private checkout on the runner
   laptop. If the Mac agent is loaded, run `GH_REPO=zaingulel/fabraik node scripts/ci-runners.mjs stop windows mac`.
   If the service list confirms the agent is absent, run `GH_REPO=zaingulel/fabraik node scripts/ci-runners.mjs stop windows`.
   `GH_REPO` pins both the pre-stop and post-stop queue reads to the private repository.
   [GitHub CLI repository selection](https://cli.github.com/manual/gh_help_environment)

   Check that `systemctl --user is-active fabraik-ci-windows.service` reports a stopped state. Repeat the direct
   Mac domain read and require the service to be absent. A machine left running or restarted means the drain is incomplete.
4. Disable and stop Linux with `systemctl --user disable --now fabraik-ci-linux.service`. Use
   `systemctl --user cat` for each unit to identify its installed definition. Move the two Fabraik user unit
   definitions out of the systemd unit search path to a reversible archive. Record their original paths and
   reload the user manager with `systemctl --user daemon-reload`.
5. Confirm that `systemctl --user list-unit-files fabraik-ci-linux.service fabraik-ci-windows.service` lists neither
   unit. Confirm that `docker ps -a --format '{{.Names}}'` lists neither `fabraik-ci-linux` nor `fabraik-ci-windows`.
   Repeat the direct Mac domain read and confirm that `com.fabraik.ci-macos` is absent from its service list.
   Require a successful `machines` read with no `fabraik-ci-macos-job` entry.
   Repeat the GitHub runner read. Require no active or busy registration for any of the three labels.
6. Retire the Fabraik-specific `recover`, `start` and `stop` calls only after the drain and all retirement checks
   pass. Preserve the Windows and macOS goldens, pinned recovery images and shared infrastructure, including the
   network and fence.

## Outages, updates and hosted recovery

An offline laptop, failed registration or stopped service or agent leaves matching jobs queued; there is no automatic
hosted fallback. GitHub [fails unmatched queued jobs after 24 hours](https://docs.github.com/en/actions/reference/runners/self-hosted-runners#routing-precedence-for-self-hosted-runners).
Job execution limits do not establish a working runner. Inspect the service's status and journal without exposing
registration contents. Repair only the reviewed owned configuration; never relax the gate or fence to produce green.

Fast GitHub registration failures can exhaust the service's ten-start limit within 600 seconds.
[systemd stops automatic restarts at that limit](https://raw.githubusercontent.com/systemd/systemd/main/man/systemd.unit.xml);
network return alone will not start the service. After correcting the cause, and only within the existing activation
gates and operating authorization, clear the failed state and start counter, then restart with these separate commands.
For Linux, use `fabraik-ci-linux.service` in both commands:

```sh
systemctl --user reset-failed fabraik-ci-windows.service
systemctl --user restart fabraik-ci-windows.service
```

Read back service status and journal, then GitHub runner and job state. Reset/restart is not a passed-check receipt.
Keep native systemd restart limits; add no custom retry loop.

A Mac that is off, asleep, logged out or unreachable over SSH leaves macOS jobs queued with no fallback, and the
session tells the owner in plain words; a job running when the Mac sleeps fails and needs a rerun. While the agent is
loaded, launchd retries a refused cycle every minute with no start limit, and each try writes one advisory to
`~/Library/Logs/fabraik-ci-macos.log`; read that log without exposing registration contents. A stop or a logout tears
the job machine down within `ExitTimeOut`. The GitHub token expires after 90 days, after which every registration
fails with the registration advisory until the owner stores a renewed token in the same keychain item.

GitHub also [refuses jobs to runners missing required updates](https://docs.github.com/en/actions/reference/runners/self-hosted-runners#runner-software-updates-on-self-hosted-runners).
With automatic updates disabled, update within 30 days of a release; critical security updates can block jobs immediately.
Keep the Windows golden's and the macOS golden's runner and tools maintained through reviewed golden changes, not an
unrecorded job-disk patch; a macOS golden refresh repeats the build and the clone proofs above.
Maintain the Linux runner and image-supplied tools through reviewed immutable image replacements.
No periodic checker, registry or image distribution mechanism is supplied here.

For recovery within the authorized operation, select the hosted route under [Select a route](#select-a-route), then
create a fresh workflow-supported pull-request event. Existing queued jobs retain their selection. Use the same head, base and merge
candidate for the comparison. For Linux, confirm `reach`, the quality shards, the Linux installed shards, every other required lane
and final `test`; for Windows, confirm both native Windows shards, hook-test step included where reached, and the final
gate from actual run data. For macOS, set `MACOS_TEST_RUNNER=hosted` and confirm both macOS installed shards on
`macos-latest` and the final gate.
Stop the affected Fabraik service or the Mac agent when local execution is unsafe, retaining the Windows and macOS
goldens and the pinned image references for review.
Leave laptop routing disabled until the failed gate or proof is resolved. A successful hosted recovery proves the
hosted candidate only; local Linux, Windows 11 and macOS commissioning results remain separately owed.

When either `installed_windows_shard_*` job on the laptop runner fails at its step `Route the temporary folder through an 8.3 short name`
with the error that the volume gave the folder no 8.3 short name, the golden's system volume makes no 8.3 short names.
A job disk cannot fix it, because its administrator passwords are gone: refresh the golden as [Preserve the golden and wrapper image](#preserve-the-golden-and-wrapper-image) says, whose step 3 of
[Install and seal one Fabraik machine](#install-and-seal-one-fabraik-machine) sets it, and keep the current golden
until the refreshed one passes.

## Where to go next

- [Which suites run where](TESTING-STRATEGY.md#6-which-suites-run-where) says which checks run locally and which run on these runners.
- [Installation matrix and evidence](INSTALL-EVIDENCE.md#installation-matrix-and-evidence) records which platforms each install proof covers.
