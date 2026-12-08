#!/usr/bin/env bash
# The backend CLI and server of the visual tests, on their fixed clock (faketime.sh).
# src/tests/utils.ts runs it as BACKEND_CLI.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
exec "$here/faketime.sh" "${VISUAL_BACKEND_BIN:-$here/../../backend/target/debug/bazarpro-backend}" "$@"
