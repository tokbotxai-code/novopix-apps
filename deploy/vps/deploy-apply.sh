#!/usr/bin/env bash
# Zapasowa droga wdrożenia /opt/novopix: gdy repo jest prywatne i git fetch nie działa, wdraża paczkę wysłaną
# przez GitHub Actions (deploy-vps.yml) do panelu. Dopóki git fetch działa, nic nie robi (wdraża novopix-update).
set -euo pipefail
R=/opt/novopix; ST=/opt/novopix-applied
[ -d "$R" ] || exit 0
timeout 60 git -C "$R" fetch -q origin main 2>/dev/null && exit 0
V=$(docker volume ls -q | grep -E '(^|_)panel-data$' | head -1); [ -n "$V" ] || exit 0
D="$(docker volume inspect -f '{{.Mountpoint}}' "$V")/deploy/novopix-apps"
[ -f "$D/LATEST" ] && [ -f "$D/app.tar.gz" ] || exit 0
SHA=$(sed -n 's/.*"sha":"\([0-9a-f]*\)".*/\1/p' "$D/LATEST")
[ -n "$SHA" ] && [ "$SHA" != "$(cat "$ST" 2>/dev/null)" ] || exit 0
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
tar -xzf "$D/app.tar.gz" -C "$TMP"
[ -f "$TMP/deploy/vps/docker-compose.yml" ] || { echo "paczka bez docker-compose.yml"; exit 1; }
rsync -a --exclude .git --exclude .env --exclude 'pantrypal-site/.well-known' "$TMP"/ "$R"/
cd "$R/deploy/vps" && docker compose --env-file "$R/.env" up -d --build && docker image prune -f >/dev/null 2>&1 || true
echo "$SHA" > "$ST"; echo "novopix-apps z paczki: ${SHA:0:8}"
