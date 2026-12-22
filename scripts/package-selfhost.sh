#!/usr/bin/env bash
set -euo pipefail
version=${1:?Pass an image tag}
[[ $version =~ ^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$ ]]
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
sed "s/^BAZARPRO_VERSION=.*/BAZARPRO_VERSION=$version/" .env.selfhost.example > "$dir/.env.selfhost.example"
grep -Fxq "BAZARPRO_VERSION=$version" "$dir/.env.selfhost.example"
cp docker-compose.{selfhost,caddy,proxy,external-db}.yml scripts/backup-selfhost.sh "$dir"
tar -czf bazarpro-selfhost.tar.gz -C "$dir" .
