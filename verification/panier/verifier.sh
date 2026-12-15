#!/usr/bin/env bash
# Vérification formelle du panier : le modèle TLA+ de l'aperçu des remises avec TLC (code actuel : doit
# passer ; code d'avant la correction : doit casser), puis le contrôle exhaustif borné sur le vrai code
# (panier.check.mjs). Code de sortie 1 si une règle casse. Voir .claude/skills/verifier-panier/SKILL.md.
#
# TLC vient de tla2tools.jar 1.7.4. Sans TLA2TOOLS, le script le télécharge une fois depuis GitHub dans
# ~/.cache/mikado-verification (même cache que mikado-b2b) et contrôle son empreinte. Java 11 ou plus
# (JAVA pour en choisir un). SANS_TLC=1 ne lance que panier.check.mjs (aucun Java requis).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
status=0

if [ "${SANS_TLC:-}" != "1" ]; then
  url=https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar
  sum=936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88
  java=${JAVA:-java}
  jar=${TLA2TOOLS:-}
  if [ -z "$jar" ]; then
    jar="${XDG_CACHE_HOME:-$HOME/.cache}/mikado-verification/tla2tools-1.7.4.jar"
    if [ ! -f "$jar" ]; then
      mkdir -p "$(dirname "$jar")"
      curl -fsSL -o "$jar.part" "$url"
      mv "$jar.part" "$jar"
    fi
  fi
  got=$( (sha256sum "$jar" 2>/dev/null || shasum -a 256 "$jar") | cut -d' ' -f1)
  if [ "$got" != "$sum" ]; then
    echo "tla2tools.jar inattendu ($jar) : empreinte $got" >&2
    exit 2
  fi
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  run() {   # run <config> : sortie de TLC dans $work/<config>.out
    cp "$here/Apercu.tla" "$here/$1.cfg" "$work/"
    (cd "$work" && "$java" -XX:+UseParallelGC -cp "$jar" tlc2.TLC -workers 1 \
      -metadir "$work/states-$1" -config "$1.cfg" Apercu.tla) > "$work/$1.out" 2>&1 || true
  }
  run Apercu
  if grep -q "No error has been found" "$work/Apercu.out"; then
    echo "Apercu : $(grep -o '[0-9,]* distinct states found' "$work/Apercu.out" | head -1), aucune règle cassée."
  else
    status=1
    echo "Apercu : règle cassée ou erreur de modèle. Sortie de TLC :" >&2
    grep -v '^Picked up' "$work/Apercu.out" >&2
  fi
  run ApercuAvant
  if grep -q "Invariant AffichageFidele is violated" "$work/ApercuAvant.out"; then
    echo "ApercuAvant : le code d'avant la correction casse toujours AffichageFidele (attendu)."
  else
    status=1
    echo "ApercuAvant : TLC ne trouve plus le bug d'avant la correction ; la règle ne sait plus casser. Sortie :" >&2
    grep -v '^Picked up' "$work/ApercuAvant.out" >&2
  fi
fi

(cd "$repo" && node verification/panier/panier.check.mjs) || status=1
exit $status
