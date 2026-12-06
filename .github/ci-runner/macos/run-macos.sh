#!/bin/bash
# Bash 3.2: the Mac's /bin/bash. printf stays the builtin, so the token and registration reach no process argv.
set -euo pipefail
export LC_ALL=C

golden=fabraik-ci-macos-golden
job=fabraik-ci-macos-job
golden_unavailable='macOS runner golden machine is unavailable. Check Tart and restore the reviewed golden, then use hosted recovery.'
removal_failed='macOS runner job machine could not be removed. Investigate fabraik-ci-macos-job, then use hosted recovery.'
registration_failed='macOS runner registration failed. Check the GitHub token in the Mac keychain and repository administration access, then use hosted recovery.'
start_failed='macOS runner job machine did not start. Check Tart, Softnet and free space, then use hosted recovery.'

refuse() {
  printf '%s\n' "$1" >&2
  exit 1
}

if (( $# != 0 )); then
  refuse 'macOS runner launcher takes no arguments. Start it only through its launch agent.'
fi

if ! space=$(df -kP "$HOME/.tart" 2>/dev/null) ||
  ! { read -r _ && read -r _ _ _ available _; } <<< "$space" ||
  [[ ! "$available" =~ ^[0-9]+$ ]]; then
  refuse 'macOS runner free space is unknown. Check the Tart folder on the Mac, then use hosted recovery.'
fi
if (( 10#$available < 62914560 )); then
  refuse 'macOS runner needs 60 GiB free on the Mac. Free disk space, then use hosted recovery until the runner returns.'
fi

if ! machines=$(tart list --source local --quiet 2>/dev/null); then
  refuse "$golden_unavailable"
fi
case $'\n'"$machines"$'\n' in
  *$'\n'"$golden"$'\n'*) ;;
  *) refuse "$golden_unavailable" ;;
esac
case $'\n'"$machines"$'\n' in
  *$'\n'"$job"$'\n'*)
    tart stop "$job" >/dev/null 2>&1 || true
    tart delete "$job" >/dev/null 2>&1 || refuse "$removal_failed"
    ;;
esac

if ! token=$(security find-generic-password -s fabraik-ci-macos -a github -w 2>/dev/null) ||
  [[ ! "$token" =~ ^[A-Za-z0-9_]+$ ]]; then
  refuse 'macOS runner token is unavailable. Check the GitHub token in the Mac keychain, then use hosted recovery.'
fi

if ! uuid=$(uuidgen 2>/dev/null | tr 'A-F' 'a-f') ||
  [[ ! "$uuid" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]]; then
  refuse "$registration_failed"
fi
name="fabraik-mac-macos-$uuid"
body="{\"name\":\"$name\",\"runner_group_id\":1,\"labels\":[\"self-hosted\",\"macOS\",\"ARM64\",\"fabraik-mac-macos\"]}"

# From here a stop from launchd only sets the flag, so the job machine is always torn down. Bash runs a trap only
# after a foreground command ends, while a trapped TERM ends `wait` at once, so the boot wait and the session run in
# the background and are waited on; `helper` holds that step's pid until its wait returns with no stop. The
# registration runs in the foreground: curl's 60-second limit keeps it inside launchd's 120-second ExitTimeOut.
stopped=0
trap 'stopped=1' TERM
tart clone "$golden" "$job" >/dev/null 2>&1 || refuse "$start_failed"

helper=
ip_status=0
registration_status=0
session_status=0
if (( ! stopped )); then
  tart run --no-graphics --no-audio --no-clipboard --net-softnet-block=@host,224.0.0.0/4 "$job" >/dev/null 2>&1 &
fi
# Tart's agent wait can end early with "RPC timed out before completing" while the guest agent starts, so the wait
# is repeated within one 300-second deadline, at most 30 times; `ip_status` keeps the last attempt's status.
left=300
deadline=$((SECONDS + left))
attempts=0
while (( ! stopped && attempts < 30 && left > 0 )); do
  attempts=$((attempts + 1))
  ip_status=0
  tart ip --resolver agent --wait "$left" "$job" >/dev/null 2>&1 &
  helper=$!
  wait "$helper" || ip_status=$?
  (( stopped )) || helper=
  (( ip_status != 0 )) || break
  left=$((deadline - SECONDS))
done
# Registering only once the machine answers means a machine that never boots spends no token call.
if (( ! stopped && ip_status == 0 )); then
  # The token reaches curl only as a --config line on stdin.
  if ! jit=$(printf 'header = "Authorization: Bearer %s"\n' "$token" |
    curl --disable --fail --silent --max-time 60 --proto '=https' --config - --request POST \
      --header 'Accept: application/vnd.github+json' --header 'X-GitHub-Api-Version: 2026-03-10' \
      --data "$body" https://api.github.com/repos/zaingulel/fabraik/actions/runners/generate-jitconfig 2>/dev/null |
    plutil -extract encoded_jit_config raw -o - - 2>/dev/null) ||
    [[ -z "$jit" || "$jit" =~ [[:space:][:cntrl:]] ]]; then
    registration_status=1
  fi
fi
if (( ! stopped && ip_status == 0 && registration_status == 0 )); then
  # The listener runs directly: the runner's run.sh exits 0 for a listener that rejected its registration.
  # shellcheck disable=SC2016 # The single-quoted text is the script the guest's bash runs; the guest expands it.
  guest='set -eu; IFS= read -r jit; [ -n "$jit" ]; export ACTIONS_RUNNER_INPUT_JITCONFIG="$jit" PATH=/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin; exec /Users/ci/actions-runner/bin/Runner.Listener run </dev/null >/dev/null 2>&1'
  printf '%s\n' "$jit" | tart exec -i "$job" /usr/bin/sudo -n -u ci -H /bin/bash -c "$guest" >/dev/null 2>&1 &
  helper=$!
  wait "$helper" || session_status=$?
  (( stopped )) || helper=
fi

# A helper is still held only when a stop interrupted its wait; cancelling it keeps the teardown from depending on
# Tart's shutdown releasing a pending `tart ip` or `tart exec`. The waits' stderr hides Bash's killed-job notice.
if [[ -n "$helper" ]]; then
  kill -KILL "$helper" 2>/dev/null || true
  wait "$helper" 2>/dev/null || true
fi
tart stop "$job" >/dev/null 2>&1 || true
wait 2>/dev/null || true
delete_status=0
tart delete "$job" >/dev/null 2>&1 || delete_status=$?

if (( stopped )); then
  (( delete_status == 0 )) || refuse "$removal_failed"
  exit 0
fi
failed=0
if (( ip_status != 0 )); then
  printf '%s\n' "$start_failed" >&2
  failed=1
elif (( registration_status != 0 )); then
  printf '%s\n' "$registration_failed" >&2
  failed=1
elif (( session_status != 0 )); then
  printf 'macOS runner session %s failed. Check the runner registration and the Mac, then use hosted recovery if it repeats.\n' "$name" >&2
  failed=1
fi
(( delete_status == 0 )) || refuse "$removal_failed"
exit "$failed"
