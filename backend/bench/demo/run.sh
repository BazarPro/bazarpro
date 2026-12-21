#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
export TARGET="ubuntu@${DEMO_HOST:?}" PROJECT="bench$(date +%s)$$"
export BASE=https://127.0.0.1:18443/api
export VISITORS=${VISITORS:-10} CASHIERS=${CASHIERS:-2} ITEMS=${ITEMS:-200} SECONDS_LOAD=${SECONDS_LOAD:-30}
export ARRIVALS=${ARRIVALS:-0}
[[ $ARRIVALS =~ ^(0|[1-9][0-9]?|100)$ ]] || exit 2
export BROWSERS=${BROWSERS:-1} SELLERS=${SELLERS:-2}
for n in "$VISITORS" "$CASHIERS" "$ITEMS" "$SECONDS_LOAD" "$BROWSERS" "$SELLERS"; do
  [[ $n =~ ^[1-9][0-9]{0,4}$ ]] || exit 2
done
(( VISITORS<=2000 && CASHIERS<=40 && ITEMS>=75 && ITEMS<=10000 && SECONDS_LOAD<=14400 && BROWSERS<=20 && SELLERS<=100 )) || exit 2
command -v k6
[[ ! -e .data.json ]] || { echo '.data.json already exists'; exit 1; }
tmp=$(mktemp -d)
export CONTROL=$tmp/ssh
out=results/$PROJECT
echo "$out"
mkdir -p "$out"
echo "$ITEMS Artikel, $VISITORS Besucher, $CASHIERS Kassen, $SELLERS Verkäufer-Tabs, $BROWSERS Chromium-Tabs, $ARRIVALS Erstaufrufe/s, ${SECONDS_LOAD}s Volllast" > "$out/profile"
remote() { ssh -S "$CONTROL" "$TARGET" "$@"; }
dir=/tmp/$PROJECT
if [[ -n ${GRID_STAGE:-} ]]; then
  [[ $GRID_STAGE =~ ^[0-9]+-[0-9]+-(75|2025)-(1000|1500|2000)(-[24]-[24])?$ ]] || exit 2
  dir=/tmp/bench-grid-$GRID_STAGE
fi
compose="cd $dir && sudo -n docker compose -p $PROJECT"
if [[ -n ${HARDWARE:-} ]]; then
  source demo/hardware.sh
else
  exchange() { remote "$@"; }
  cleanup() {
    set +e
    for pid in ${arrivals:-} ${browser:-} ${monitor:-} ${probe:-} ${load:-}; do kill "$pid" 2>/dev/null; done
    rm -f .data.json
    local result=0
    remote "$compose down -v && rm -rf $dir && sudo systemctl stop $PROJECT.timer" || { echo "Remote cleanup pending"; result=1; }
    ssh -S "$CONTROL" -O exit "$TARGET"
    rm -rf "$tmp"
    if ((result)); then exit 1; fi
  }
  ssh -M -S "$CONTROL" -fnNT -o ExitOnForwardFailure=yes -o BatchMode=yes -o ServerAliveInterval=15 \
    -i "${DEMO_KEY:-$HOME/.ssh/bazarpro_demo}" -L 127.0.0.1:18443:127.0.0.1:18443 "$TARGET"
  trap cleanup EXIT
  trap 'exit 130' INT TERM
  # HTTP and WebSocket traffic share a dedicated SSH connection. The demo host
  # defaults to 1024 descriptors, exhausted around 500 visitors. Only raise the
  # soft limit of this connection, leaving the system and other sessions alone.
  if (( VISITORS >= 400 )); then
    remote '
      set -eu
      case "$(ps -p "$PPID" -o comm=)" in
        sshd|sshd-session) ;;
        *) echo "Unexpected SSH parent" >&2; exit 1 ;;
      esac
      soft=$(prlimit --pid "$PPID" --nofile --output SOFT --noheadings)
      if [ "$soft" -lt 8192 ]; then prlimit --pid "$PPID" --nofile=8192:; fi
    '
  fi
  tar -C demo -cf - compose.yml routes.yml | remote "mkdir -m700 $dir && cd $dir && tar xf - &&
    for service in backend frontend; do sudo docker inspect -f '{{.Config.Image}}' bazarpro-demo-\$service-1; done |
    sed '1s/^/BACKEND_IMAGE=/;2s/^/FRONTEND_IMAGE=/' > .env && cat .env &&
    sudo systemd-run --unit=$PROJECT --on-active=$((SECONDS_LOAD+900))s /usr/bin/docker compose -f $dir/compose.yml --env-file $dir/.env -p $PROJECT down -v" | tee "$out/images"
fi
remote "$compose up -d"
sql="sudo docker exec -i $PROJECT-postgres-1 psql -XAt -U bazarpro -v ON_ERROR_STOP=1"
export VISITOR_ACCOUNTS=$((VISITORS<200?VISITORS:200))
remote "$sql -v items=$ITEMS -v cashiers=$CASHIERS -v accounts=$((VISITOR_ACCOUNTS+CASHIERS+1))" < demo/items.sql
remote "$compose restart backend"
curl -kfSs --retry 20 --retry-all-errors --retry-delay 1 "$BASE/query/events.get" -H 'Content-Type: application/json' -d '{}' >/dev/null
event=$(remote "$sql -c \"select event_id from event_products group by event_id order by count(*) desc limit 1\"")
emails=$(remote "$sql -c \"select distinct email from users join products on users.id=vendor_id join event_products ep on products.id=ep.product_id join auth_accounts a on a.user_id=users.id where ep.event_id='$event' and a.provider='password' and users.email_verified_at is not null limit $SELLERS\"" | paste -sd,)
EVENT="$event" SELLER_EMAILS="$emails" NODE_TLS_REJECT_UNAUTHORIZED=0 node demo/prepare.mjs
audit() { remote "$sql -v event=$event" < demo/check.sql; }
audit | tee "$out/before"
grep -q '^.*|0$' "$out/before"
remote "while sudo docker inspect $PROJECT-backend-1 >/dev/null 2>&1; do date +%s; head -1 /proc/stat; grep MemAvailable /proc/meminfo; sudo docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}} {{.NetIO}}' | grep ^$PROJECT; sleep 2; done" > "$out/server.log" &
monitor=$!
backend_cpu() { remote "sudo docker exec $PROJECT-backend-1 cat /sys/fs/cgroup/cpu.stat" | awk '/^usage_usec /{print $2}'; }
if [[ -n ${GRID_STAGE:-} ]]; then
  if [[ -n ${HARDWARE:-} ]]; then
    verify_hardware
  fi
  source demo/coordinate.sh
  export GRID_ROLE=checkout VISITORS=0
fi
backend_cpu > "$out/backend.cpu"
# A lightweight reference through the same reverse proxy, without the SSH tunnel.
remote 'while sudo docker inspect '"$PROJECT"'-backend-1 >/dev/null 2>&1; do
  curl -ksS --max-time 5 -o /dev/null -w "%{http_code} %{time_total}\n" \
    https://127.0.0.1:18443/api/query/events.get -H "Content-Type: application/json" -d "{}" || true
  sleep 2
done' > "$out/local.log" &
probe=$!
if ((ARRIVALS)); then
  k6 run -q --address=127.0.0.1:0 --insecure-skip-tls-verify --summary-export "$out/firstvisit.json" -e RATE="$ARRIVALS" -e DURATION="${SECONDS_LOAD}s" -e DEMO_RUN=1 firstvisit.js > "$out/firstvisit.log" &
  arrivals=$!
fi
STOP_FILE="$out/stop" node demo/browser.mjs > "$out/browser.json" &
browser=$!
k6 run -q --address=127.0.0.1:0 --insecure-skip-tls-verify --summary-export "$out/k6.json" -e DEMO_RUN=1 -e SIGNED_IN=0.3 -e DURATION="${SECONDS_LOAD}s" bazaar.js > "$out/k6.log" &
load=$!
(while ps -p "$load" -o etimes=,pcpu=,rss=; do sleep 2; done) > "$out/generator.log" &
generator=$!
status=0
load_code=0
wait "$load" || load_code=$?
if [[ -n ${GRID_STAGE:-} ]]; then
  if ((load_code != 0 && load_code != 99)); then exit "$load_code"; fi
  finish_workers visitors
  if ((load_code)); then status=99; fi
elif ((load_code)); then
  status=1
  touch "$out/stop"
  if [[ -n ${arrivals:-} ]]; then kill "$arrivals" 2>/dev/null || true; fi
fi
unset load
wait "$generator" || true
if [[ -n ${arrivals:-} ]]; then
  wait "$arrivals" || status=1
  unset arrivals
fi
wait "$browser" || status=1
unset browser
if [[ -n ${HARDWARE:-} ]]; then hardware_sample >> "$out/hardware"; fi
backend_cpu >> "$out/backend.cpu"
kill "$probe" 2>/dev/null || true
wait "$probe" || true
unset probe
audit | tee "$out/after"
if [[ -n ${GRID_STAGE:-} ]]; then
  node demo/report.mjs "$out" > "$out/report.md" || { code=$?; if ((code != 99)); then exit "$code"; fi; status=99; }
  cat "$out/report.md"
else
  node demo/report.mjs "$out" | tee "$out/report.md"
fi
exit "$status"
