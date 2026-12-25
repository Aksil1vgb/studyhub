#!/bin/sh
# Démarre StudyHub sous Linux ou macOS : crée la configuration au premier lancement, puis lance l'application.
set -eu
cd "$(dirname "$0")"

if ! docker info >/dev/null 2>&1; then
  echo "Docker n'est pas installé, pas démarré, ou ton compte n'a pas le droit de l'utiliser." >&2
  exit 1
fi

if [ ! -f .env ]; then
  password=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
  (umask 077 && printf 'STUDYHUB_DB_PASSWORD=%s\nSTUDYHUB_PORT=8090\n' "$password" > .env)
  # Un téléchargement raté n'empêche pas de démarrer.
  sh ./modeles.sh || true
fi

echo "Démarrage de StudyHub. Le premier lancement télécharge les composants et peut prendre plusieurs minutes."
docker compose up -d --build --wait
port=${STUDYHUB_PORT:-$(sed -n "s/^STUDYHUB_PORT=\([0-9][0-9]*\).*/\1/p" .env)}
echo "StudyHub est prêt : http://localhost:${port:-8090}"
