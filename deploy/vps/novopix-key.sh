#!/usr/bin/env bash
# Przygotowanie /opt/novopix (repo novopix-apps) do pracy jako repo prywatne: klucz wdrożeniowy bez daty ważności.
# Klucz publiczny: https://pantrypal.novopix.uk/.well-known/deploy-novopix-apps.pub. Remote przełącza się na SSH
# dopiero gdy GitHub przyjmie klucz, więc do tego czasu novopix-update pobiera jak dotąd.
set -euo pipefail
R=/opt/novopix; KEY=/opt/novopix-deploy-key; PUB=$R/pantrypal-site/.well-known
[ -d "$R/.git" ] || exit 0
[ -f "$KEY" ] || { command -v ssh-keygen >/dev/null || exit 0; ssh-keygen -t ed25519 -N '' -q -C vps-novopix-apps -f "$KEY"; }
chmod 600 "$KEY"; mkdir -p "$PUB"; cmp -s "$KEY.pub" "$PUB/deploy-novopix-apps.pub" || cp "$KEY.pub" "$PUB/deploy-novopix-apps.pub"
SSHC="ssh -i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o BatchMode=yes"
URL=git@github.com:tokbotxai-code/novopix-apps.git
[ "$(git -C "$R" remote get-url origin)" = "$URL" ] && exit 0
if GIT_SSH_COMMAND="$SSHC" timeout 30 git ls-remote -q "$URL" main >/dev/null 2>&1; then
  git -C "$R" config core.sshCommand "$SSHC"
  git -C "$R" remote set-url origin "$URL"
  echo "novopix-apps: pobieranie przez klucz wdrożeniowy"
fi
