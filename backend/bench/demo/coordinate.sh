# Sourced by run.sh in grid mode. Files live only inside the private stack directory.
start_workers() {
  stage=$dir/$1
  if [[ -n ${HARDWARE:-} ]]; then hardware_sample > "$out/hardware"; fi
  exchange "mkdir -m700 $stage && cat > $stage/tmp && mv $stage/tmp $stage/input &&
    timeout 240 sh -c 'until test -f $stage/ready-1 && test -f $stage/ready-2 && test -f $stage/ready-3; do sleep 1; done' &&
    rm $stage/input && touch $stage/go" < "$tmp/visitors.json"
}
finish_workers() {
  for i in 1 2 3; do
    exchange "timeout 160 sh -c 'until test -f $stage/done-$i; do sleep 1; done' && cat $stage/done-$i" > "$out/$1-$i.json"
    exchange "cat $stage/time-$i" > "$out/$1-$i.time"
  done
}
# No checkout credentials or inventory on visitor machines.
node -e 'const {event,visitors}=require("./.data.json"); console.log(JSON.stringify({event,visitors,products:[],cashiers:[],sellers:[],organizer:null}))' > "$tmp/visitors.json"
if ((ITEMS == 75 && VISITORS == 1000)); then
  for rate in 50 100; do
    start_workers firstvisit-$rate
    finish_workers firstvisit-$rate
  done
fi
echo 'Drei Besucherrechner und eine separate Kasse' >> "$out/profile"
start_workers visitors-$VISITORS
