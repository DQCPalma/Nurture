#!/usr/bin/env bash
# Builds and publishes a Nurture release to GitHub (Windows installer + auto-update metadata,
# signed Android APK, Android OTA web bundle). Usage: scripts/release.sh "Notas curtas"
# Requires: gh (logged in), Node 22+, JDK 21, Android SDK, signing key in ~/.nurture-signing.
# Bump www/version.js + native/*/package.json first. Edit native/mobile/min-native.txt
# whenever native (Android) code/plugins change — older APKs will then be asked to reinstall.
set -euo pipefail
cd "$(dirname "$0")/.."
V=$(node -p "require('./native/mobile/package.json').version")
[ "$V" = "$(node -p "require('./native/windows/package.json').version")" ] || { echo "Versões Windows/Android diferentes"; exit 1; }
grep -q "NURTURE_VERSION='$V'" www/version.js || { echo "www/version.js não é $V"; exit 1; }
git diff --quiet && git diff --cached --quiet || { echo "Há alterações por commitar"; exit 1; }
MIN=$(tr -d '[:space:]' < native/mobile/min-native.txt)
for t in test_*.cjs; do node "$t" >/dev/null; done; for t in test_v*.py; do PYTHONUTF8=1 python "$t" >/dev/null; done; echo "Testes OK"
OUT="releases/$V"; rm -rf "$OUT"; mkdir -p "$OUT"
( cd native/windows && npm ci --no-audit --no-fund >/dev/null && npm run build:win >/dev/null )
cp "native/windows/dist/Nurture-Setup-$V.exe" "native/windows/dist/Nurture-Setup-$V.exe.blockmap" native/windows/dist/latest.yml "$OUT/"
export JAVA_HOME="${JAVA_HOME:-$(ls -d "/c/Program Files/Eclipse Adoptium/"jdk-21* | head -1)}" ANDROID_HOME="${ANDROID_HOME:-$LOCALAPPDATA/Android/Sdk}"
( cd native/mobile && npm ci --no-audit --no-fund >/dev/null && npm run android:sync >/dev/null && cd android && ./gradlew.bat assembleRelease --no-daemon -q )
cp native/mobile/android/app/build/outputs/apk/release/app-release.apk "$OUT/Nurture-$V.apk"
python - "$OUT/nurture-web-$V.zip" native/mobile/native-www <<'PY'
import sys,zipfile,os
z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED)
for r,_,fs in os.walk(sys.argv[2]):
    for f in fs: p=os.path.join(r,f); z.write(p,os.path.relpath(p,sys.argv[2]).replace(os.sep,'/'))
PY
WS=$(sha256sum "$OUT/nurture-web-$V.zip" | cut -c1-64)
{ echo "Nurture $V — ${1:-atualização}"; echo; echo "**Não é um dispositivo médico.** Atualiza dentro da app: Definições → Atualizações."; echo;
  echo "- Windows: \`Nurture-Setup-$V.exe\` (não assinado)"; echo "- Android: \`Nurture-$V.apk\`"; echo "- Web: https://dqcpalma.github.io/Nurture/"; echo; echo "SHA-256:"; (cd "$OUT" && sha256sum *.exe *.apk *.zip | sed 's/^/    /'); echo;
  echo "<!-- nurture-update {\"minNative\":\"$MIN\",\"web\":\"nurture-web-$V.zip\",\"webSha256\":\"$WS\"} -->"; echo; echo "🤖 Generated with [Claude Code](https://claude.com/claude-code)"; } > "$OUT/NOTES.md"
gh release create "v$V" -R DQCPalma/Nurture --target "$(git rev-parse HEAD)" --prerelease --title "Nurture $V" --notes-file "$OUT/NOTES.md" "$OUT"/*.exe "$OUT"/*.blockmap "$OUT"/latest.yml "$OUT"/*.apk "$OUT"/*.zip
echo "Publicado: https://github.com/DQCPalma/Nurture/releases/tag/v$V"
