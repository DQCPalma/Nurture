#!/usr/bin/env bash
# Builds the Google Play edition (local-only, no family server, no self-update) as a signed AAB
# plus an APK for device testing. Separate application id from the private family build.
# Output: releases/store-<version>/  (not committed). Upload the .aab manually in Play Console.
set -euo pipefail
cd "$(dirname "$0")/.."
APP_ID="${STORE_APP_ID:-io.github.dqcpalma.nurture}"; APP_NAME="${STORE_APP_NAME:-Nurture}"
V=$(node -p "require('./native/mobile/package.json').version")
B=build/store-android; rm -rf "$B"; mkdir -p "$B"
( cd native/mobile && tar --exclude=node_modules --exclude=android --exclude=ios --exclude=native-www -cf - . ) | ( cd "$B" && tar -xf - )
node -e "const f='$B/capacitor.config.json',c=require('./'+f);c.appId='$APP_ID';c.appName='$APP_NAME';require('fs').writeFileSync(f,JSON.stringify(c,null,2))"
export NURTURE_STORE=1
# Store edition: no self-update plugin, no remote push (Firebase) — stub their JS imports and drop the packages.
node -e "
const fs=require('fs'),f='$B/native-entry.js';let s=fs.readFileSync(f,'utf8');
s=s.replace(\"import {CapacitorUpdater as U} from '@capgo/capacitor-updater';\",'const U={notifyAppReady:async()=>{},current:async()=>({}),download:async()=>{throw Error(\"store\")},set:async()=>{}};');
s=s.replace(\"import {PushNotifications as P} from '@capacitor/push-notifications';\",'const P={requestPermissions:async()=>({receive:\"denied\"}),addListener:async()=>({remove(){}}),register:async()=>{},removeAllListeners:async()=>{}};');
if(/capgo|push-notifications/.test(s))throw Error('stub failed');fs.writeFileSync(f,s);
const pf='$B/package.json',p=JSON.parse(fs.readFileSync(pf,'utf8'));delete p.dependencies['@capgo/capacitor-updater'];delete p.dependencies['@capacitor/push-notifications'];fs.writeFileSync(pf,JSON.stringify(p,null,2));
const cf='$B/capacitor.config.json',c=JSON.parse(fs.readFileSync(cf,'utf8'));delete c.plugins.CapacitorUpdater;fs.writeFileSync(cf,JSON.stringify(c,null,2));"
rm -f "$B/package-lock.json"
export JAVA_HOME="${JAVA_HOME:-$(ls -d "/c/Program Files/Eclipse Adoptium/"jdk-21* | head -1)}" ANDROID_HOME="${ANDROID_HOME:-$LOCALAPPDATA/Android/Sdk}"
( cd "$B" && npm install --no-audit --no-fund >/dev/null && npm run android:init >/dev/null && cd android && ./gradlew.bat bundleRelease assembleRelease --no-daemon -q )
OUT="releases/store-$V"; rm -rf "$OUT"; mkdir -p "$OUT"
cp "$B/android/app/build/outputs/bundle/release/app-release.aab" "$OUT/Nurture-store-$V.aab"
cp "$B/android/app/build/outputs/apk/release/app-release.apk" "$OUT/Nurture-store-$V-test.apk"
(cd "$OUT" && sha256sum * > SHA256SUMS.txt)
echo "Store build: $OUT ($APP_ID)"
