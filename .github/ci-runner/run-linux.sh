#!/usr/bin/bash
set -euo pipefail
export LC_ALL=C

if (( $# != 0 )); then
  printf '%s\n' 'The Linux runner launcher accepts no arguments.' >&2
  exit 1
fi

image=sha256:d3eb1fbee6527e1a635c3bb270715efe9d0e55a00cb7bfa9268204638ea88540
if ! actual_image=$(timeout 60 docker image inspect --format '{{.Id}}' "$image" 2>/dev/null) ||
  [[ "$actual_image" != "$image" ]]; then
  printf '%s\n' 'Linux runner image is unavailable. Check Docker access and restore the reviewed image, then use hosted recovery.' >&2
  exit 1
fi

if ! names=$(timeout 60 docker container ls --all --filter name=fabraik-ci-linux --format '{{.Names}}' 2>/dev/null); then
  printf '%s\n' 'Linux runner container state is unavailable. Check Docker access, then use hosted recovery.' >&2
  exit 1
fi
if [[ $'\n'"$names"$'\n' == *$'\n'fabraik-ci-linux$'\n'* ]]; then
  printf '%s\n' 'Linux runner container name is occupied. Investigate fabraik-ci-linux before restarting; use hosted recovery.' >&2
  exit 1
fi

if ! jit=$(timeout 60 gh api --method POST /repos/zaingulel/fabraik/actions/runners/generate-jitconfig \
  -H 'X-GitHub-Api-Version: 2026-03-10' \
  -f "name=fabraik-laptop-linux-$(cat /proc/sys/kernel/random/uuid)" \
  -F runner_group_id=1 \
  -f 'labels[]=self-hosted' -f 'labels[]=Linux' -f 'labels[]=X64' -f 'labels[]=fabraik-laptop-linux' \
  --jq '.encoded_jit_config | strings | select(length > 0 and (test("[[:space:][:cntrl:]]") | not))' 2>/dev/null) ||
  [[ -z "$jit" || "$jit" =~ [[:space:][:cntrl:]] ]]; then
  printf '%s\n' 'Linux runner registration failed. Check host GitHub authentication and repository administration access, then use hosted recovery.' >&2
  exit 1
fi

export ACTIONS_RUNNER_INPUT_JITCONFIG="$jit"
exec docker run --rm --pull=never --init --cpus=2 --name fabraik-ci-linux \
  --network fabraik-ci --user pwuser --cap-drop ALL \
  --security-opt no-new-privileges --pids-limit 8192 \
  --memory 6g --memory-swap 6g --shm-size 2g \
  --env ACTIONS_RUNNER_INPUT_JITCONFIG \
  "$image"
