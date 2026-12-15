#!/usr/bin/env bash
# A throwaway Postgres for the visual tests, its clock frozen at VISUAL_NOW (faketime.sh):
# now() decides which bazaars are running and is where the demo data starts from. Its timers do not fire under libfaketime (no statement timeouts, no deadlock
# detection); the backend relies on neither. Without autovacuum: its statistics change the
# plans, and with them the order rows are written and random() is drawn in the seed. A new cluster in $VISUAL_PG_DIR on every start, in the foreground, so
# Playwright stops it after the run. Needs the Postgres server binaries (initdb, postgres).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
port="${VISUAL_PG_PORT:-55499}"
dir="${VISUAL_PG_DIR:-$here/../../playwright/.visual/postgres}"

bin="${PG_BIN:-}"
if [ -z "$bin" ]; then
  if command -v pg_config >/dev/null && [ -x "$(pg_config --bindir)/initdb" ]; then
    bin="$(pg_config --bindir)"
  else
    # Debian and Ubuntu: the newest installed server (a client alone has no initdb)
    bin="$(ls -d /usr/lib/postgresql/*/bin/initdb 2>/dev/null | sort -V | tail -n 1)"
    bin="${bin%/initdb}"
  fi
fi
if [ -z "$bin" ] || [ ! -x "$bin/initdb" ]; then
  echo "postgres.sh: initdb not found; install the Postgres server or set PG_BIN" >&2
  exit 1
fi

rm -rf "$dir"
mkdir -p "$dir"
"$bin/initdb" -D "$dir" -U bazarpro --auth=trust --encoding=UTF8 --locale=C.UTF-8 >/dev/null
# The database first, on a short start of its own on the next port: Playwright waits for
# the port only, and the backend must find the database as soon as it is open. Its name
# has to end in _test (playwright.visual.config.ts).
setup_port=$((port + 1))
"$bin/pg_ctl" -D "$dir" -o "-p $setup_port -k '' -h 127.0.0.1" -w -s -l "$dir/setup.log" start
"$bin/createdb" -h 127.0.0.1 -p "$setup_port" -U bazarpro "${VISUAL_PG_DATABASE:-bazarpro_visual_test}"
"$bin/pg_ctl" -D "$dir" -w -s stop

# Frozen at VISUAL_NOW: every transaction, the seed's too, starts at that very moment, so
# what the seed writes relative to now() is the same on every run. The backend's clock runs
# on (an offset, faketime.sh); it does its own timing.
if [ -n "${VISUAL_NOW:-}" ]; then
  export FAKETIME="$(date -u -d "$VISUAL_NOW" '+%Y-%m-%d %H:%M:%S')" TZ=UTC
fi
exec "$here/faketime.sh" "$bin/postgres" -D "$dir" -p "$port" -k '' -h 127.0.0.1 \
  -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c timezone=UTC \
  -c autovacuum=off
