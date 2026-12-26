#!/bin/sh
# One-time setup for a fresh local Compose stack.
set -eu
cd "$(dirname "$0")/.."

if [ -e .env ] || [ -L .env ]; then
  echo "Keeping the existing .env. See docs/installation.md for restart and setup steps." >&2
  exit 1
fi

docker compose version >/dev/null
docker info >/dev/null
db_password=$(openssl rand -hex 32)
session_secret=$(openssl rand -hex 48)
owner_password=$(openssl rand -hex 24)
(
  umask 077
  set -C
  printf 'POSTGRES_PASSWORD=%s\nJWT_SECRET=%s\n' "$db_password" "$session_secret" > .env
)

# Use the generated credentials even if the shell defines unrelated secrets.
unset POSTGRES_PASSWORD JWT_SECRET
docker compose up --build --wait
docker compose exec -T -e OWNER_EMAIL=owner@example.com -e OWNER_PASSWORD="$owner_password" api npm run create-owner
printf 'Local owner: owner@example.com\nLocal password: %s\n' "$owner_password"
docker compose exec -T -e NODE_ENV=development -e ALLOW_DOCKER_DATABASE_HOST=true api npm run demo
printf 'Sign in at http://127.0.0.1:%s\n' "${ADMIN_PORT:-35898}"
