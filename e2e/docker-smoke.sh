#!/usr/bin/env bash
# Smoke test de l'image Docker : démarrage, migrations, connexion, upload
# (sharp + better-sqlite3 natifs sous Alpine) et affichage public.
# Usage : e2e/docker-smoke.sh <image>
set -euo pipefail

IMAGE="${1:?usage: $0 <image>}"
NAME="photo-gallery-smoke-$$"
PORT="${SMOKE_PORT:-3999}"
BASE="http://localhost:${PORT}"
PASSWORD="smoke-password"
JAR="$(mktemp)"
HERE="$(cd "$(dirname "$0")" && pwd)"

cleanup() {
  local status=$?
  if [ $status -ne 0 ]; then
    echo "::group::Logs du conteneur"
    docker logs "$NAME" 2>&1 || true
    echo "::endgroup::"
  fi
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  rm -f "$JAR"
  exit $status
}
trap cleanup EXIT

fail() { echo "❌ $*" >&2; exit 1; }

docker run -d --name "$NAME" -p "${PORT}:3000" \
  -e PASSWORD="$PASSWORD" \
  -e SESSION_SECRET="smoke-session-secret-with-at-least-32-chars" \
  "$IMAGE" >/dev/null

echo "⏳ Attente du démarrage..."
for _ in $(seq 1 30); do
  curl -fs -o /dev/null "$BASE/" && break
  sleep 1
done
curl -fs -o /dev/null "$BASE/" || fail "le serveur ne répond pas"
echo "✅ Page d'accueil servie"

VERSION=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "${HERE}/../package.json")
[ -n "$VERSION" ] || fail "version introuvable dans package.json"
curl -fs "$BASE/" | grep -q "Photo Gallery v${VERSION}" || fail "version v${VERSION} absente du footer"
echo "✅ Version v${VERSION} affichée dans le footer"

status=$(curl -s -o /dev/null -w '%{http_code}' -c "$JAR" -H 'content-type: application/json' \
  -d '{"password":"mauvais"}' "$BASE/login")
[ "$status" = "401" ] || fail "mauvais mot de passe : attendu 401, reçu $status"

status=$(curl -s -o /dev/null -w '%{http_code}' -c "$JAR" -H 'content-type: application/json' \
  -d "{\"password\":\"$PASSWORD\"}" "$BASE/login")
[ "$status" = "200" ] || fail "connexion : attendu 200, reçu $status"
echo "✅ Connexion"

body=$(curl -fs -b "$JAR" "$BASE/admin")
grep -q "Administration de la Galerie" <<<"$body" || fail "page admin inaccessible"
echo "✅ Page admin"

body=$(curl -fs -b "$JAR" -H "origin: $BASE" -H 'x-sveltekit-action: true' -H 'accept: application/json' \
  -F "photo=@${HERE}/assets/smoke.jpg;type=image/jpeg" "$BASE/admin?/uploadPhoto")
grep -q '"type":"success"' <<<"$body" || fail "upload : $body"
echo "✅ Upload (sharp)"

curl -fs -o /dev/null "$BASE/photos/smoke.jpg" || fail "photo originale non servie"
curl -fs -o /dev/null "$BASE/photos/minias/smoke-minia.jpg" || fail "miniature non servie"
echo "✅ Photo et miniature servies"

body=$(curl -fs "$BASE/")
grep -q '/photos/smoke.jpg' <<<"$body" || fail "la photo n'apparaît pas dans la galerie publique"
echo "✅ Photo visible dans la galerie (better-sqlite3)"

# Les données doivent survivre à un redémarrage (migrations idempotentes).
docker restart "$NAME" >/dev/null
for _ in $(seq 1 30); do
  curl -fs -o /dev/null "$BASE/" && break
  sleep 1
done
curl -fs "$BASE/" | grep -q '/photos/smoke.jpg' || fail "photo perdue après redémarrage"
echo "✅ Redémarrage sans perte de données"

echo "🎉 Smoke test Docker réussi"
