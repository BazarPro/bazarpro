#!/usr/bin/env bash
# CI only. Use the actual release bundle and a throwaway Compose project.
set -euo pipefail
dir=$(mktemp -d)
tar xzf bazarpro-selfhost.tar.gz -C "$dir"
cd "$dir"
export COMPOSE_PROJECT_NAME="smoke-$$"
export COMPOSE_FILE=docker-compose.selfhost.yml:ci.yml
trap 'docker compose down -v; rm -rf "$dir"' EXIT
sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 24)/" \
    -e 's/^AUTH_SMTP_HOST=.*/AUTH_SMTP_HOST=mailpit/' \
    -e 's/^AUTH_SMTP_PORT=.*/AUTH_SMTP_PORT=1025/' \
    -e 's/^AUTH_SMTP_STARTTLS=.*/AUTH_SMTP_STARTTLS=false/' \
    -e 's/^AUTH_SMTP_USER=.*/AUTH_SMTP_USER=/' \
    -e 's/^ADMIN_EMAIL=.*/ADMIN_EMAIL=admin@example.org/' .env.selfhost.example > .env
# Keep Docker discovery and both host rules. Use Traefik's default certificate offline.
sed -i 's/\.tls.certresolver=le/.tls=true/; /--certificatesresolvers\./d' docker-compose.selfhost.yml
cat >ci.yml <<'YAML'
services:
  mailpit:
    image: axllent/mailpit:v1.27.8
    ports: ['127.0.0.1:8025:8025']
  # A proxy of GitHub's runner may hold 127.0.0.2:443, which blocks 443 on all addresses
  traefik:
    ports: !override ['127.0.0.1:80:80', '127.0.0.1:443:443']
YAML
for variant in proxy caddy external-db; do
  EXTERNAL_DATABASE_URL=postgres://example/db docker compose -f docker-compose.selfhost.yml -f "docker-compose.$variant.yml" config -q
done
# Now and then something on GitHub's runner still holds port 443: say who, and try once more
docker compose up -d --wait --wait-timeout 240 || {
  sudo ss -ltnp 'sport = :443' || true
  sleep 15
  docker compose up -d --wait --wait-timeout 240
}
request() {
  curl -kfSs --resolve basar.example.org:443:127.0.0.1 "https://basar.example.org$1" "${@:2}"
}
sql() { docker compose exec -T postgres psql -U bazarpro -At -v ON_ERROR_STOP=1 -c "$1"; }
post() { request "/api/$1" -H 'Content-Type: application/json' -b cookies -c cookies -d "$2"; }
touch cookies
request / --retry 10 --retry-all-errors --retry-delay 2 > index.html
grep -q 'bazarpro-config' index.html
test "$(curl -ksS -o /dev/null -w '%{http_code}' https://127.0.0.1/)" = 404
request /api/auth/providers | jq -e 'has("google")'
# A successful WebSocket stays open until curl times out.
request /api/ws --http1.1 -D headers -m 2 -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
  -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' || test "$?" = 28
grep -q '^HTTP/1.1 101' headers
post auth/password '{"flow":"signUp","email":"admin@example.org","password":"testing123!"}'
for i in {1..30}; do
  id=$(curl -fsS localhost:8025/api/v1/messages | jq -r '.messages[0].ID // empty')
  if [[ -n $id ]]; then break; fi
  sleep 1
done
code=$(curl -fsS "localhost:8025/api/v1/message/$id" | jq -er '.HTML | capture("code-container.>(?<code>[0-9]{6})").code')
post auth/password "{\"flow\":\"email-verification\",\"email\":\"admin@example.org\",\"code\":\"$code\"}" | jq -e '.signingIn'
post mutation/instance.checkSystem '{}' | jq -e '.value.database and .value.storage'
uid=$(sql "SELECT id FROM users WHERE system_role='admin'")
catid=$(sql 'SELECT id FROM categories c WHERE parent_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM categories sub WHERE sub.parent_id=c.id) LIMIT 1')
start=$(date -d tomorrow +%s000)
end=$((start+3600000))
post mutation/events.createEvent "{\"title\":\"Smoke test\",\"description\":\"Second hand\",\"location\":\"Hall\",\"startDate\":$start,\"endDate\":$end,\"contactInfo\":\"admin@example.org\",\"categories\":[],\"services\":[],\"visibility\":\"public\",\"commission\":10}" | jq -e '.value'
post mutation/products.addProduct "{\"title\":\"Smoke bike\",\"vendorId\":\"$uid\",\"description\":\"Blue bike\",\"condition\":\"good\",\"images\":[],\"productCategory\":\"$catid\",\"price\":40,\"readyForSale\":true,\"sold\":false}" | jq -e '.value'
docker compose exec -T backend sh -c 'echo test >/data/files/check'
./backup-selfhost.sh
docker compose up -d --force-recreate --wait --wait-timeout 240
test "$(sql "SELECT count(*) FROM events WHERE title='Smoke test'")" = 1
sql 'CREATE DATABASE restored'
docker compose exec -T postgres pg_restore --exit-on-error -U bazarpro -d restored < backups/*/database.dump
test "$(docker compose exec -T postgres psql -U bazarpro -d restored -Atc "SELECT count(*) FROM products WHERE title='Smoke bike'")" = 1
test "$(tar -xOzf backups/*/files.tar.gz ./check)" = test
