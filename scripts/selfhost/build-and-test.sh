#!/usr/bin/env bash
# Build the self-hosted Dokan image and smoke-test it. Rootless (podman) — no docker daemon.
#
#   ./scripts/selfhost/build-and-test.sh            # amd64 image + container smoke test
#   ./scripts/selfhost/build-and-test.sh --arm64    # same, built for Oracle Ampere (aarch64)
#
# Build-time args are the NEXT_PUBLIC_* values: they are inlined into the client bundle, so they
# cannot be supplied later at `run`. Everything server-only stays in the runtime env file.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

ENVF=.env.local
get() { grep -m1 "^$1=" "$ENVF" | cut -d= -f2-; }

TAG=dokan-selfhost:test
PLATFORM=linux/amd64
[ "${1:-}" = "--arm64" ] && PLATFORM=linux/arm64

echo "== platform: $PLATFORM"
podman build --platform "$PLATFORM" -t "$TAG" \
  --build-arg NEXT_PUBLIC_SITE_URL=https://dokanstore.xyz \
  --build-arg NEXT_PUBLIC_SUPABASE_URL="$(get NEXT_PUBLIC_SUPABASE_URL)" \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY="$(get NEXT_PUBLIC_SUPABASE_ANON_KEY)" \
  --build-arg NEXT_PUBLIC_VAPID_PUBLIC_KEY="$(get NEXT_PUBLIC_VAPID_PUBLIC_KEY)" \
  -f Dockerfile . 2>&1 | tail -30
BUILD_EXIT=${PIPESTATUS[0]}
echo "BUILD_EXIT=$BUILD_EXIT"
[ "$BUILD_EXIT" = "0" ] || exit "$BUILD_EXIT"

echo "== runtime env"
RUNENV="$(mktemp)"
{
  echo "NEXT_PUBLIC_SITE_URL=https://dokanstore.xyz"
  echo "SITE_URL=https://dokanstore.xyz"
  for k in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY \
           DATABASE_URL HEALTH_TOKEN NEXT_PUBLIC_VAPID_PUBLIC_KEY VAPID_PRIVATE_KEY \
           VAPID_CONTACT TELEGRAM_BOT_TOKEN TELEGRAM_BOT_USERNAME TELEGRAM_WEBHOOK_SECRET \
           SENTRY_DSN NEXT_PUBLIC_SENTRY_DSN SENTRY_ORG SENTRY_PROJECT \
           SIGNUP_ENABLED REQUIRE_TABLE_TOKEN ORDERS_TOKEN_TELEMETRY; do
    v="$(get "$k")"; [ -n "$v" ] && echo "$k=$v"
  done
} > "$RUNENV"

echo "== run"
podman rm -f dokan-smoke >/dev/null 2>&1
podman run -d --name dokan-smoke --env-file "$RUNENV" -p 127.0.0.1:3300:3000 "$TAG" >/dev/null
for i in $(seq 1 30); do
  code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' http://127.0.0.1:3300/api/health)
  [ "$code" = "200" ] && break
  sleep 3
done

echo "== smoke"
for p in /api/health / /login /demo /demo/menu/table-1; do
  printf '%-22s ' "$p"
  curl -s -m 20 -o /tmp/self-$$.html -w '%{http_code} %{size_download}b\n' "http://127.0.0.1:3300$p"
done
echo -n "title: "; grep -o '<title>[^<]*</title>' /tmp/self-$$.html | head -1
echo -n "health: "; curl -s -m 10 http://127.0.0.1:3300/api/health | head -c 200; echo
rm -f "$RUNENV"
echo "== leaving container 'dokan-smoke' on 127.0.0.1:3300 (podman rm -f dokan-smoke to stop)"
