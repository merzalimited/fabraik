#!/bin/bash
# Bash 3.2: the Mac's /bin/bash. The forced command of the laptop's key in the Mac's authorized_keys: sshd passes the
# requested command in SSH_ORIGINAL_COMMAND, which is matched whole against four exact words and never evaluated.
set -euo pipefail
export LC_ALL=C

agent=com.fabraik.ci-macos

case ${SSH_ORIGINAL_COMMAND-} in
  state) launchctl print "gui/$(id -u)/$agent" >/dev/null 2>&1 || exit 1 ;;
  start) exec launchctl bootstrap "gui/$(id -u)" "$HOME/Developer/fabraik-ci-macos/$agent.plist" ;;
  stop)
    # bootout returns before the launcher's teardown ends, so the stop waits for launchd to unload the agent.
    launchctl bootout "gui/$(id -u)/$agent"
    waited=0
    while launchctl print "gui/$(id -u)/$agent" >/dev/null 2>&1; do
      (( waited < 130 )) || exit 1
      sleep 1
      waited=$((waited + 1))
    done
    ;;
  machines) exec /Applications/tart.app/Contents/MacOS/tart list --source local --quiet ;;
  *)
    printf '%s\n' 'fabraik-mac runs only state, start, stop or machines.' >&2
    exit 2
    ;;
esac
