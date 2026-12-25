#!/bin/sh
# Propose un modèle d'IA locale et télécharge celui qui est choisi. Rien n'est téléchargé sans réponse.
# Mêmes choix que scripts/modeles.ps1 : change les deux ensemble.
set -eu
search=qwen3-embedding:0.6b
later="Pour choisir un modèle plus tard, lance : sh modeles.sh"

# Sans clavier, par exemple dans un script, la réponse est 0.
ask() {
  printf '%s : ' "$1"
  read -r answer || { answer=0; echo; }
}

retry_or_leave() {
  ask "Appuie sur Entrée quand c'est fait, ou tape 0 pour continuer sans IA"
  if [ "$answer" = 0 ]; then
    echo "$later"
    exit 0
  fi
}

show() {
  mark=
  [ "$1" = "$advised" ] && mark=" [conseillé]"
  ollama show "$2" >/dev/null 2>&1 && mark="$mark [déjà installé]"
  printf '  %s. %-11s %s.%s\n' "$1" "$2" "$3" "$mark"
}

printf '\nIA locale\n'
echo "L'assistant, les synthèses et les QCM ont besoin d'un modèle d'IA, qui tourne sur ton ordinateur avec Ollama."
echo "Le reste de StudyHub fonctionne sans."

until command -v ollama >/dev/null 2>&1; do
  printf "\nOllama n'est pas installé. Installe-le depuis https://ollama.com/download\n"
  retry_or_leave
done
until ollama list >/dev/null 2>&1; do
  printf '\nOllama est installé mais ne répond pas. Ouvre son application, ou lance « ollama serve » dans un autre terminal.\n'
  retry_or_leave
done

advised=2
memory=$(nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>/dev/null | head -n 1 | tr -d ' \r' || true)
case $memory in
  '' | *[!0-9]*) ;;
  *)
    printf '\nCarte graphique NVIDIA trouvée, avec %s Go de mémoire.\n' "$(((memory + 512) / 1024))"
    if [ "$memory" -lt 7500 ]; then advised=1; fi
    ;;
esac

printf '\nQuel modèle veux-tu ? La taille est celle du téléchargement, la mémoire celle de la carte graphique.\n'
show 1 qwen3.5:4b "3,3 Go, carte de 6 Go. Le plus léger, à prendre aussi sans carte graphique. Moins juste dans nos essais"
show 2 qwen3:8b "5,2 Go, carte de 8 Go. Le plus essayé avec StudyHub"
show 3 qwen3:14b "9,3 Go, carte de 12 Go ou plus. Pas essayé avec StudyHub"
echo "  0. Aucun      StudyHub sans IA locale."
echo "Avec un modèle, StudyHub télécharge aussi $search (0,6 Go), qui cherche dans tes documents."

model=
while [ -z "$model" ]; do
  ask "Ton choix (0, 1, 2 ou 3)"
  case $answer in
    0) echo "Aucun modèle téléchargé. $later"; exit 0 ;;
    1) model=qwen3.5:4b ;;
    2) model=qwen3:8b ;;
    3) model=qwen3:14b ;;
  esac
done

for name in "$model" "$search"; do
  if ! ollama pull "$name"; then
    echo "Le téléchargement de $name a échoué. Vérifie ta connexion et la place sur le disque. $later" >&2
    exit 1
  fi
done
echo "Le modèle $model est installé."
echo "Si tu en as plusieurs, choisis celui par défaut dans Paramètres > Modèles d'IA."
if [ "$(uname)" = Linux ]; then
  echo "Sous Linux, Ollama demande un réglage pour que StudyHub puisse le joindre : docs/guide.md, « Ollama sous Linux »."
fi
