#!/usr/bin/env bash
# Keep release tags, recent builds and images referenced by any container.
set -euo pipefail

cutoff=$(date -u -d '7 days ago' +%F)
used=$(docker container ls -aq | xargs -r docker container inspect --format '{{.Image}}')

docker image ls --no-trunc --format '{{.Repository}}:{{.Tag}} {{.ID}} {{.CreatedAt}}' |
  while read -r tag id created _; do
    [[ $tag =~ ^ghcr\.io/bazarpro/core(/backend)?:[0-9a-f]{40}$ ]] || continue
    [[ $created < $cutoff ]] || continue
    grep -Fxq "$id" <<< "$used" && continue
    printf '%s\n' "$tag"
  done | xargs -r -n 50 docker image rm
