#!/usr/bin/env bash
# Four independent runners. Only the coordinator writes to the test bazaar.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
[[ ${GRID_ID:?} =~ ^[0-9]+-[0-9]+$ && ${WORKER:?} =~ ^[0-3]$ ]] || exit 2
profile=${PROFILE:-all}
[[ $profile == all || $profile =~ ^(75|2025)-(1000|1500|2000)$ ]] || exit 2
export CASHIERS=5 SELLERS=5 BROWSERS=2 SECONDS_LOAD=30 ARRIVALS=0
export BASE=https://127.0.0.1:18443/api
if ((WORKER)); then
  [[ ! -e .data.json ]] || exit 1
  tmp=$(mktemp -d)
  target="ubuntu@${DEMO_HOST:?}"
  remote() { ssh -S "$tmp/ssh" "$target" "$@"; }
  ssh -M -S "$tmp/ssh" -fnNT -o ExitOnForwardFailure=yes -o BatchMode=yes -o ServerAliveInterval=15 \
    -i "${DEMO_KEY:-$HOME/.ssh/bazarpro_demo}" -L 127.0.0.1:18443:127.0.0.1:18443 "$target"
  trap 'rm -f .data.json; ssh -S "$tmp/ssh" -O exit "$target"; rm -rf "$tmp"' EXIT
  remote 'soft=$(prlimit --pid "$PPID" --nofile --output SOFT --noheadings)
    if [ "$soft" -lt 8192 ]; then prlimit --pid "$PPID" --nofile=8192:; fi'
fi

worker() {
  local scenario=$1 total=$2 count code=0
  count=$((total / 3 + (WORKER <= total % 3)))
  local name=$scenario-$total
  local stage=$dir/$name
  remote "timeout 360 sh -c 'until test -f $stage/input; do sleep 1; done' && cat $stage/input" > .data.json
  remote "touch $stage/ready-$WORKER && timeout 180 sh -c 'until test -f $stage/go; do sleep 0.2; done'"
  echo "$name · $count"
  local -a opts=(-e DEMO_RUN=1 -e DURATION=30s)
  if [[ $scenario == visitors ]]; then
    opts+=(-e VISITORS="$count" -e CASHIERS=0 -e SIGNED_IN=0.3 -e GRID_ROLE=visitor bazaar.js)
  else
    opts+=(-e RATE="$count" firstvisit.js)
  fi
  /usr/bin/time -f "%U %S %e %M" -o "$tmp/time" k6 run -q --insecure-skip-tls-verify --summary-export "$tmp/stats" "${opts[@]}" > "$tmp/log" 2>&1 || code=$?
  # Exit 99 is a missed threshold. Transport/initialisation failures abort the series.
  if ((code != 0 && code != 99)); then tail -20 "$tmp/log"; exit "$code"; fi
  rm .data.json
  remote "cd $stage && cat > time-$WORKER" < "$tmp/time"
  remote "cd $stage && cat > part-$WORKER && mv part-$WORKER done-$WORKER" < "$tmp/stats"
}

status=0
for ITEMS in 75 2025; do
  for VISITORS in 1000 1500 2000; do
    [[ $profile == all || $profile == "$ITEMS-$VISITORS" ]] || continue
    export ITEMS VISITORS GRID_STAGE="$GRID_ID-$ITEMS-$VISITORS"
    dir=/tmp/bench-grid-$GRID_STAGE
    if ((WORKER)); then
      if ((ITEMS == 75 && VISITORS == 1000)); then
        worker firstvisit 50
        worker firstvisit 100
      fi
      worker visitors "$VISITORS"
    else
      demo/run.sh || { code=$?; if ((code != 99)); then exit "$code"; fi; status=1; }
    fi
  done
done
exit "$status"
