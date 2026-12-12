#!/usr/bin/env bash
# Pobieranie prywatnego repo bez wygasającego tokenu: klucz wdrożeniowy (deploy key, tylko odczyt, bez daty ważności).
# Użycie: gh_fetch <katalog-src> <repo> <plik-klucza> [plik-tokenu]
# Klucz tworzy się sam; jego część publiczna (nie jest tajna) trafia na
# https://pantrypal.novopix.uk/.well-known/deploy-<repo>.pub, skąd dodaje się ją w GitHubie jako deploy key.
# Dopóki GitHub nie zna klucza, działa stary token (jeśli jest).
gh_fetch() {
  local DEP=${GH_DEPTH:+--depth $GH_DEPTH} SRC=$1 REPO=$2 KEY=$3 TOK=${4:-} PUBDIR=/opt/novopix/pantrypal-site/.well-known
  if [ ! -f "$KEY" ] && command -v ssh-keygen >/dev/null; then ssh-keygen -t ed25519 -N '' -q -C "vps-$REPO" -f "$KEY"; fi
  [ -f "$KEY" ] && chmod 600 "$KEY"
  if [ -f "$KEY.pub" ] && [ -d /opt/novopix/pantrypal-site ]; then mkdir -p "$PUBDIR"; cmp -s "$KEY.pub" "$PUBDIR/deploy-$REPO.pub" || cp "$KEY.pub" "$PUBDIR/deploy-$REPO.pub"; fi
  local SSHC="ssh -i $KEY -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o BatchMode=yes"
  local URL="git@github.com:tokbotxai-code/$REPO.git"
  if [ -f "$KEY" ] && GIT_SSH_COMMAND="$SSHC" timeout 30 git ls-remote -q "$URL" main >/dev/null 2>&1; then
    [ -d "$SRC/.git" ] || GIT_SSH_COMMAND="$SSHC" git clone -q $DEP "$URL" "$SRC"
    git -C "$SRC" remote set-url origin "$URL"
    GIT_SSH_COMMAND="$SSHC" git -C "$SRC" fetch -q $DEP origin main
  elif [ -n "$TOK" ] && [ -f "$TOK" ]; then
    local H="Authorization: Basic $(printf 'x-access-token:%s' "$(cat "$TOK")" | base64 -w0)"
    [ -d "$SRC/.git" ] || git -c http.extraheader="$H" clone -q $DEP "https://github.com/tokbotxai-code/$REPO" "$SRC"
    git -C "$SRC" remote set-url origin "https://github.com/tokbotxai-code/$REPO"
    git -C "$SRC" -c http.extraheader="$H" fetch -q $DEP origin main
  elif [ "${GH_PUBLIC:-}" = 1 ]; then
    [ -d "$SRC/.git" ] || git clone -q $DEP "https://github.com/tokbotxai-code/$REPO" "$SRC"
    git -C "$SRC" fetch -q $DEP origin main
  elif B=$(gh_bundle "$REPO"); then
    # Repo prywatne bez klucza i tokenu: git bundle wysłany przez GitHub Actions do panelu (deploy-vps.yml w repo)
    [ -d "$SRC/.git" ] || { git init -q "$SRC"; git -C "$SRC" remote add origin "https://github.com/tokbotxai-code/$REPO"; }
    git -C "$SRC" fetch -q "$B" "main:refs/remotes/origin/main"
    [ -n "$(git -C "$SRC" rev-parse -q --verify HEAD)" ] || git -C "$SRC" reset -q --hard origin/main
  else
    echo "Brak dostępu do $REPO: dodaj klucz $PUBDIR/deploy-$REPO.pub jako deploy key"; return 1
  fi
}

# Ścieżka do ostatniego bundla repo w wolumenie panelu (panel-data/deploy/<repo>/repo.bundle)
gh_bundle() {
  local V F; V=$(docker volume ls -q 2>/dev/null | grep -E '(^|_)panel-data$' | head -1); [ -n "$V" ] || return 1
  F="$(docker volume inspect -f '{{.Mountpoint}}' "$V")/deploy/$1/repo.bundle"; [ -s "$F" ] && git bundle list-heads "$F" 2>/dev/null | grep -q refs/heads/main && echo "$F"
}
