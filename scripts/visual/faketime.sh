#!/usr/bin/env bash
# Runs a command on the fixed clock of the visual tests (playwright.visual.config.ts):
# libfaketime moves the clock by $FAKETIME (e.g. "+8640000", seconds), so the backend,
# the demo data and Postgres all live at the same moment on every run.
set -euo pipefail
if [ -z "${FAKETIME:-}" ]; then
  echo "faketime.sh: FAKETIME is not set (playwright.visual.config.ts sets it)" >&2
  exit 1
fi
lib="${LIBFAKETIME:-}"
if [ -z "$lib" ]; then
  for candidate in \
    /usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1 \
    /usr/lib/aarch64-linux-gnu/faketime/libfaketime.so.1 \
    /usr/lib/faketime/libfaketime.so.1 \
    /usr/local/lib/faketime/libfaketime.so.1; do
    if [ -f "$candidate" ]; then lib="$candidate"; break; fi
  done
fi
if [ -z "$lib" ]; then
  echo "faketime.sh: libfaketime not found; install it (apt install faketime) or set LIBFAKETIME" >&2
  exit 1
fi
export LD_PRELOAD="$lib${LD_PRELOAD:+:$LD_PRELOAD}"
# Each process keeps its own clock otherwise, starting at the moment it starts
export FAKETIME_DONT_RESET=1
exec "$@"
