#!/bin/bash
# Prepares the golden guest. Runs as admin through `tart exec`; root steps use `sudo -n`. Bash 3.2, and no shasum,
# which needs Perl.
set -euo pipefail

runner_sha256=df4cebda25c86a886ed204e49fee63f5c2e7cec5f447b5c98440a826bbdf9df2

refuse() {
  printf 'provision check failed: %s\n' "$1" >&2
  exit 1
}

# Blocking the host also blocks DNS through the gateway, so the guest resolves through public servers.
sudo -n networksetup -setdnsservers Ethernet 1.1.1.1 1.0.0.1

download=$(mktemp -d)
archive="$download/actions-runner-osx-arm64-2.338.0.tar.gz"
curl --disable --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 300 \
  --output "$archive" https://github.com/actions/runner/releases/download/v2.338.0/actions-runner-osx-arm64-2.338.0.tar.gz
digest=$(openssl dgst -sha256 "$archive")
[[ "${digest##* }" == "$runner_sha256" ]] || refuse 'the runner download does not match its pinned hash'

sudo -n sysadminctl -addUser ci -fullName 'Fabraik CI' -password "$(openssl rand -hex 24)" -home /Users/ci
sudo -n createhomedir -c -u ci

sudo -n mkdir /Users/ci/actions-runner
sudo -n tar -xzf "$archive" -C /Users/ci/actions-runner
sudo -n chown -R ci:staff /Users/ci/actions-runner
rm -rf "$download"

# Admin keeps its passwordless sudo, so the host can run the job as `ci`.
admin_password=$(openssl rand -hex 24)
sudo -n sysadminctl -adminUser admin -adminPassword admin -resetPasswordFor admin -newPassword "$admin_password"
sudo -n sysadminctl -autologin set -userName admin -password "$admin_password"

if dseditgroup -o checkmember -m ci admin >/dev/null 2>&1; then
  refuse 'ci is an administrator'
fi
if sudo -n -u ci -H /usr/bin/sudo -n true >/dev/null 2>&1; then
  refuse 'ci can use sudo'
fi
if dscl . -authonly admin admin >/dev/null 2>&1; then
  refuse 'the admin password is still the default'
fi
[[ "$(stat -f %Su /Users/ci/actions-runner/run.sh)" == ci ]] || refuse 'run.sh is not owned by ci'
[[ "$(networksetup -getdnsservers Ethernet)" == $'1.1.1.1\n1.0.0.1' ]] || refuse 'the DNS servers are not 1.1.1.1 and 1.0.0.1'

sw_vers -productVersion
printf '%s\n' 'provision check passed'
rm -f -- "$0"
