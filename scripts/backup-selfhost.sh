#!/usr/bin/env bash
# Run in the installation directory. Only for local PostgreSQL and local uploads.
set -euo pipefail
umask 077
compose() { docker compose "$@"; }
compose exec -T backend sh -ec 'test -z "$S3_BUCKET" && case "$DATABASE_URL" in *@postgres:5432/bazarpro) exit 0;; *) exit 1;; esac' || {
  echo 'Requires running backend, bundled PostgreSQL and local uploads.' >&2
  exit 1
}
dest="${1:-backups}/$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$(dirname "$dest")"
mkdir "$dest"
trap 'compose start backend >&2' EXIT
compose stop backend
compose exec -T postgres pg_dump -U bazarpro -Fc bazarpro > "$dest/database.dump"
compose exec -T postgres pg_restore --list < "$dest/database.dump" >/dev/null
compose run --rm -T --no-deps --entrypoint tar backend -czf - -C /data/files . > "$dest/files.tar.gz"
tar -tzf "$dest/files.tar.gz" >/dev/null
(cd "$dest" && sha256sum database.dump files.tar.gz > SHA256SUMS)
echo "$dest"
