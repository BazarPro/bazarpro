#!/usr/bin/env bash
# SSH access of a deploy job (.github/workflows/pipeline.yml): writes the private key and
# trusts only the host key stored in the repository, never one asked from the network.
#
# Usage: ci-ssh.sh <key file>, with SSH_HOST, SSH_PORT (default 22), SSH_HOST_KEY
# ("ssh-ed25519 AAAA…", one key per line) and SSH_PRIVATE_KEY (base64) in the environment
set -euo pipefail

key_file=$1
for name in SSH_HOST SSH_HOST_KEY SSH_PRIVATE_KEY; do
  if [ -z "${!name:-}" ]; then
    echo "::error::$name is missing, see docs/env.md" >&2
    exit 1
  fi
done

host=$SSH_HOST
if [ "${SSH_PORT:-22}" != 22 ]; then host="[$SSH_HOST]:$SSH_PORT"; fi

umask 077
mkdir -p ~/.ssh
printf '%s' "$SSH_PRIVATE_KEY" | base64 -d > "$key_file"
chmod 600 "$key_file"
while read -r type key _; do
  [ -z "$type" ] || echo "$host $type $key"
done <<< "$SSH_HOST_KEY" >> ~/.ssh/known_hosts

# A malformed key would only show up as a failed connection later
if ! ssh-keygen -F "$host" -f ~/.ssh/known_hosts > /dev/null ||
  ! ssh-keygen -l -f ~/.ssh/known_hosts > /dev/null; then
  echo "::error::SSH_HOST_KEY holds no valid host key" >&2
  exit 1
fi
