#!/usr/bin/env bash
# The backend server of the visual tests (playwright.visual.config.ts) on its fixed clock
# (faketime.sh), with the demo data of src/tests/visual/fixture.
#
# The demo data is seeded once and kept as a dump: a new seed differs in its random ids,
# and with them in every order that falls back to an id, so the screenshots would differ
# too. VISUAL_RESEED=1 (npm run test:visual:reseed) seeds it anew, on the frozen clock of
# the tests, and replaces the dump; new screenshots have to be taken then. Migrations newer
# than the dump run when the server starts, like on a real instance.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
fixture="$here/../../src/tests/visual/fixture"
storage="${STORAGE_DIR:?STORAGE_DIR is not set}"

rm -rf "$storage"
mkdir -p "$storage"
if [ "${VISUAL_RESEED:-}" = "1" ] || [ ! -f "$fixture/demo.sql.gz" ]; then
  "$here/backend.sh" run seed.removeAllData '{}' >/dev/null
  # Without photos: the drawn placeholder is part of the fixture
  "$here/backend.sh" seed --no-images
  # The banner of the demo instance is not part of a real one; no emails from the tests
  "$here/backend.sh" run featureFlags.set '{"key":"is_demo_mode","value":false}' >/dev/null
  "$here/backend.sh" run featureFlags.set '{"key":"is_e2e_auth_skip_email","value":true}' >/dev/null
  rm -rf "$fixture"
  mkdir -p "$fixture"
  pg_dump "$DATABASE_URL" --no-owner --no-privileges | gzip -9 -n > "$fixture/demo.sql.gz"
  cp -r "$storage/." "$fixture/files"
  echo "serve.sh: new demo data in $fixture"
  # From the dump like on every other run: rows come back in its order
  psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 \
    -c 'DROP SCHEMA public CASCADE' -c 'CREATE SCHEMA public' >/dev/null
  rm -rf "$storage"
  mkdir -p "$storage"
fi
# pg_dump 17 sets transaction_timeout, which older servers (16 on ubuntu-24.04) do not know
gunzip -c "$fixture/demo.sql.gz" | grep -v '^SET transaction_timeout' |
  psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 >/dev/null
# What came after the dump and needs no new seed; the command brings the schema up to date
"$here/backend.sh" run featureFlags.set '{"key":"is_e2e_auth_skip_email","value":true}' >/dev/null
for sql in min-commission event-insights payouts applications; do
  psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -f "$here/../../src/tests/visual/$sql.sql"
done
cp -r "$fixture/files/." "$storage"
exec "$here/backend.sh"
