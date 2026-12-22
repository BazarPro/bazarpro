# Sourced by run.sh on the isolated coordinator VM. Only the rendezvous
# directory and three loopback-only reverse forwards live on the demo host.
[[ ${GRID_STAGE:-} && $HARDWARE =~ ^(2-2|4-2|4-4)$ ]] || exit 2
cores=${HARDWARE%-*}
memory=${HARDWARE#*-}
slice=$PROJECT.slice
cg=/sys/fs/cgroup/$slice
[[ $(nproc) -ge 4 && $(sudo docker info -f '{{.CgroupDriver}}:{{.CgroupVersion}}') == systemd:2 ]] || {
  echo "Need four CPUs and Docker with systemd cgroup v2" >&2
  exit 2
}

relay() { ssh -S "$CONTROL-$1" "$TARGET" "${@:2}"; }
exchange() { relay 1 "$@"; }
remote() { bash -eo pipefail -c "$1"; }

hardware_cleanup() {
  set +e
  for pid in ${relay_monitor:-} ${browser:-} ${monitor:-} ${probe:-} ${load:-}; do kill "$pid" 2>/dev/null; done
  rm -f .data.json
  local result=0
  if [[ -f $dir/compose.yml ]]; then
    remote "$compose down -v" || result=1
  fi
  sudo systemctl stop "$slice" 2>/dev/null || true
  if [[ -S $CONTROL-1 ]]; then exchange "rm -rf $dir" || result=1; fi
  for i in 1 2 3; do
    if [[ -S $CONTROL-$i ]]; then ssh -S "$CONTROL-$i" -O exit "$TARGET" || result=1; fi
  done
  rm -rf "$dir" "$tmp"
  if ((result)); then exit 1; fi
}
mkdir -m700 "$dir"
trap hardware_cleanup EXIT
trap 'exit 130' INT TERM
for i in 1 2 3; do
  ssh -M -S "$CONTROL-$i" -fnNT -o ExitOnForwardFailure=yes -o BatchMode=yes -o ServerAliveInterval=15 \
    -i "${DEMO_KEY:-$HOME/.ssh/bazarpro_demo}" -R "127.0.0.1:1944$i:127.0.0.1:18443" "$TARGET"
  relay "$i" 'soft=$(prlimit --pid "$PPID" --nofile --output SOFT --noheadings)
    if [ "$soft" -lt 8192 ]; then prlimit --pid "$PPID" --nofile=8192:; fi'
done
exchange "mkdir -m700 $dir"
cp demo/{compose,routes}.yml "$dir/"
exchange 'for service in backend frontend; do sudo docker inspect -f "{{.Config.Image}}" bazarpro-demo-$service-1; done' |
  sed '1s/^/BACKEND_IMAGE=/;2s/^/FRONTEND_IMAGE=/' > "$dir/.env"
cp "$dir/.env" "$out/images"
# One shared limit for all services, never a separate budget per container.
sudo systemd-run --unit="$PROJECT-guard" --slice="$slice" /usr/bin/sleep 600
sudo systemctl set-property --runtime "$slice" AllowedCPUs="0-$((cores-1))" MemoryMax="${memory}G" MemorySwapMax=0
[[ $(cat "$cg/memory.swap.max") == 0 ]]
[[ $(cat "$cg/cpuset.cpus.effective") == "0-$((cores-1))" && $(cat "$cg/memory.max") == "$((memory*1024**3))" ]]
echo "$cores vCPU, $memory GiB für den Stack auf dem Runner (Kasse lokal)" >> "$out/profile"
{
  echo services:
  for service in postgres backend seed frontend proxy; do
    echo "  $service:"
    echo "    cgroup_parent: $slice"
    echo "    cpuset: '0-$((cores-1))'"
  done
} > "$dir/compose.override.yml"

verify_hardware() {
  for service in postgres backend frontend proxy; do
    local pid
    pid=$(sudo docker inspect -f '{{.State.Pid}}' "$PROJECT-$service-1")
    grep -Fq "0::/$slice/" "/proc/$pid/cgroup"
    grep -E "^Cpus_allowed_list:[[:space:]]+0-$((cores-1))$" "/proc/$pid/status" >> "$out/limits"
  done
  # A busy relay can mask a faster stack. Sample it independently.
  exchange "while test -d $dir; do head -1 /proc/stat; sleep 2; done" > "$out/relay.log" &
  relay_monitor=$!
  cat "$cg/cpuset.cpus.effective" "$cg/memory.max" "$cg/memory.swap.max" >> "$out/limits"
}
hardware_sample() {
  date +%s%N
  awk '/^usage_usec /{print $2}' "$cg/cpu.stat"
  sudo docker exec "$PROJECT-proxy-1" cat /sys/fs/cgroup/cpu.stat | awk '/^usage_usec /{print $2}'
  cat "$cg/memory.peak"
  awk '/^oom_kill /{print $2}' "$cg/memory.events"
}
