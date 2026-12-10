# Nurture V4.9 — Multi-Platform Distribution Readiness Checklist

Single canonical React/TypeScript/Vite app (`app-v45/dist`) across Web/PWA, Android, iOS, and Windows Desktop. Version managed centrally in `src/v44/version.js`.

## 1. Web & Installable PWA (Cloudflare Pages Free)
- [x] `manifest.webmanifest`, brand icons (`192`, `512`), `precache-manifest.json`, safe offline `sw.js` (zero API/auth caching, Cloudflare Pages non-redirected `./` fallback).
- [x] Security headers & CSP in `app-v45/public/_headers`.
- [ ] CTO approval to apply `202612100008_v49_commercial_readiness.sql` + `202612100009_v49_authz_grants.sql` on `nurture-beta` (after already-applied `202612100007_v482_authz_null_hardening.sql`) and promote branch.

## 2. Android (Capacitor — `native/mobile/`)
- [x] App ID preserved (`io.github.dqcpalma.nurture` / legacy signing key outside repo).
- [x] `npm run android:sync:universal` bundles `app-v45/dist` + lazy `vendor/` without separate private/store editions.
- [ ] Physical device verification: offline startup, PDF share sheet, local notification timing, locked-screen alarm warning.
- [ ] Legal review of Privacy Policy & Google Play Data Safety form before Play Console submission.

## 3. iOS (Capacitor / Safari PWA — `native/mobile/`)
- [x] Safari PWA install instructions (`Partilhar → Adicionar ao ecrã principal`) and `apple-mobile-web-app-capable` metadata.
- [x] `npm run ios:sync:universal` prepared for macOS/Xcode build environment.
- [ ] Physical iPhone test (Safari PWA + Capacitor build when macOS/Apple Developer account is available).

## 4. Windows Desktop (Electron — `native/windows/`)
- [x] App ID preserved (`pt.francisco.babycare`), `npm run build:win:universal` consumes `app-v45/dist` + `vendor/`.
- [x] Secure session adapter supports Electron DPAPI (`FranciscoNative.sessionSave/Load`) and native "Save As".
- [ ] Code signing evaluation before public commercial distribution.
