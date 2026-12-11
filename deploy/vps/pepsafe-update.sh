#!/usr/bin/env bash
# Strona pepsafe.info z własnego serwera: płytka kopia repo pepsafe w /opt/pepsafe-site/src (Caddy podaje ją jako /srv/pepsafe).
# Repo prywatne: klucz wdrożeniowy (gh-fetch.sh). Uruchamiane co 5 min z rentproof-update (root).
set -euo pipefail
D=/opt/pepsafe-site; mkdir -p "$D"; cd "$D"
exec 8>/var/lock/pepsafe-update.lock; flock -n 8 || exit 0
# bezpiecznik: kopia zajmuje ok. 1,7 GB; bez 4 GB wolnego miejsca nic nie pobieramy
[ -d src/.git ] || [ "$(df -Pk "$D" | awk 'NR==2{print $4}')" -gt 4194304 ] || { echo "pepsafe.info: za mało miejsca"; exit 0; }
. /opt/novopix/deploy/vps/gh-fetch.sh
GH_PUBLIC=1 GH_DEPTH=1 gh_fetch "$D/src" pepsafe "$D/.deploy-key" || true
[ -d src/.git ] || exit 0
NEW=$(git -C src rev-parse FETCH_HEAD 2>/dev/null || git -C src rev-parse origin/main)
[ "$NEW" = "$(git -C src rev-parse HEAD)" ] || { git -C src reset -q --hard "$NEW"; echo "pepsafe.info: ${NEW:0:8}"; }
