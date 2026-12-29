#!/usr/bin/env bash
# Construit et signe l'application Android, voir docs/android.md.
# À fournir : ANDROID_JAR (classes d'Android), KEYSTORE (clé de signature) et KEYSTORE_PASS (son mot de passe).
# DEBUG=1, facultatif : version d'essai, inspectable depuis un ordinateur. Ne pas la livrer.
# BACKUP, facultatif : sauvegarde d'essai pour tester la copie des cours.
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_JAR:?}" "${KEYSTORE:?}" "${KEYSTORE_PASS:?}"
export KEYSTORE_PASS
version=$(node -p "require('../frontend/package.json').version")
IFS=. read -r major minor patch <<<"$version"
# Android refuse d'installer un numéro plus petit que le précédent.
code=$((major * 1000000 + minor * 1000 + patch * 10 + ${BUILD:-0}))

(cd ../frontend && npm run build:phone)
rm -rf build && mkdir -p build/{assets,classes,test}
cp -r ../frontend/dist-phone build/assets/site

aapt package -f -m -J build -S res -M AndroidManifest.xml -I "$ANDROID_JAR"
javac -nowarn -Xlint:-options -encoding UTF-8 --release 8 -cp "$ANDROID_JAR" -d build/classes \
  $(find src build/fr -name '*.java')

if [[ -n ${BACKUP:-} ]]; then
  javac -encoding UTF-8 -cp "build/classes:$ANDROID_JAR" -d build/test test/*.java
  java -ea -cp "build/test:build/classes:$ANDROID_JAR" fr.studyhub.telephone.CourseCopyTest "$BACKUP"
fi

dalvik-exchange --dex --min-sdk-version=26 --output=build/classes.dex build/classes
# Sans filtre de noms : par défaut, aapt laisse de côté les fichiers qui commencent par « _ ».
aapt package -f -S res -M AndroidManifest.xml -A build/assets --ignore-assets '' -I "$ANDROID_JAR" \
  ${DEBUG:+--debug-mode} --version-code "$code" --version-name "$version" -F build/brut.apk
(cd build && aapt add brut.apk classes.dex >/dev/null)
zipalign -f 4 build/brut.apk build/aligne.apk
apksigner sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASS --min-sdk-version 26 --out "build/StudyHub-$version.apk" build/aligne.apk
apksigner verify --min-sdk-version 26 "build/StudyHub-$version.apk"
echo "android/build/StudyHub-$version.apk"
