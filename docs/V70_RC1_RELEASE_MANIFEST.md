# Nurture V7.0.0-rc.1 Release Manifest (SUPERSEDED by 7.0.0-rc.2)

> **Status: SUPERSEDED** by [V70_RC2_RELEASE_MANIFEST.md](V70_RC2_RELEASE_MANIFEST.md) (`7.0.0-rc.2`, commit `7f4e802`, Android `versionCode 70001`), which fixes backup restore caregiver preservation and invented diaper `'no'` values. `rc.1` files remain on disk for comparison.

- **Release Source Commit:** `e1555f5` (`feature/v70-commercial-launch-readiness`, PR #15)
- **CI Status on `e1555f5`:** 7/7 PASS (`test`, `browser-smoke`, `real-schema-sync`, `v45-postgres-rls`, `edge-runtime-smoke`, `v45-shell-build`, `Cloudflare Pages` preview `ef8df509-20c2-47ef-ae48-dcaec9eb32c0`)
- **Production Impact:** None (no production deploy, no migration 0010, no Edge Functions deploy, no `main` merge, no public OTA release)

## Build Artifacts (All Built From `e1555f5`)

| Artifact | Path | Bytes | SHA-256 | Version | versionCode | Package / App ID | Signing Status | Source Commit |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- |
| Web/PWA Synthetic Preview | `D:\Temp\nurture-v70-rc1-web-synthetic.zip` (Cloudflare Pages preview: `ef8df509-20c2-47ef-ae48-dcaec9eb32c0`) | 5,882,962 | `2d3bd6b9102de9bb0f784d286a8991baa735f2f2a4d9fd3276be583a169b17c5` | `7.0.0-rc.1` | N/A | Web/PWA synthetic preview | N/A (static web bundle) | `e1555f5` |
| Commercial Website Preview | `D:\AI Projects\Nurture\landing\index.html` | 3,542 | `674cdc479f0b48a0f96a841a8527831edbfacf9a5d6375c6310fec9b7dd58062` | `7.0.0-rc.1` | N/A | Static landing page | N/A | `e1555f5` |
| Windows RC Installer (NSIS) | `D:\AI Projects\Nurture\native\windows\dist\Nurture-RC-Setup-7.0.0-rc.1.exe` | 126,557,428 | `7e2aeb152d234996d140128f883ad4e53bbbc5460db0ce07d01673c18564da36` | `7.0.0-rc.1` | N/A | `pt.francisco.babycare.rc` (`Nurture RC`, `userData: AppData\Roaming\Nurture RC`, `updaterCacheDirName: nurture-babycare-rc-updater`, auto-update disabled) | Unsigned (private RC test build; no code signing certificate configured) | `e1555f5` |
| Android RC APK | `D:\AI Projects\Nurture\native\mobile\android\app\build\outputs\apk\debug\app-debug.apk` | 14,054,363 | `b3f36449369c2821f00dc2d88ff51e384aa6beae99f7b43bebe70b61fdcd327a` | `7.0.0-rc.1` | `70000` | `pt.francisco.babycare.rc` | Debug-signed (`CN=Android Debug, O=Android, C=US`, SHA-256 `42f82c535c52e87f55601461c4f30216dd49eea4e55430990f118e7783f889bf`); side-by-side private RC test build | `e1555f5` |
| Android RC AAB | `D:\AI Projects\Nurture\native\mobile\android\app\build\outputs\bundle\debug\app-debug.aab` | 12,175,587 | `40ad255e2cb0d78b1482175e12bc69760040b82207b00fa5219df1c51c5b0656` | `7.0.0-rc.1` | `70000` | `pt.francisco.babycare.rc` | **Debug-signed — NOT FOR GOOGLE PLAY** (`CN=Android Debug, O=Android, C=US`, SHA-256 `42f82c535c52e87f55601461c4f30216dd49eea4e55430990f118e7783f889bf`). Production release keystore (`CN=Nurture, O=Nurture Project`, SHA-256 `c7ac5b88...07acb2`) is not present in this environment; no replacement key was created. | `e1555f5` |

## Android Emulator Acceptance (`nurture35`, `adb -e` only)

- **Side-by-side install (`pt.francisco.babycare.rc`):** **PASS** (`adb -e install -r` succeeded without uninstalling or clearing any existing app; `dumpsys package` verified `versionCode=70000`, `versionName=7.0.0-rc.1`).
- **Notification permission (`POST_NOTIFICATIONS` allow & deny):** **PASS** (`pm grant` -> `granted=true`; `pm revoke` -> `granted=false`).
- **Launch & restart persistence:** **PASS** (launched `pt.francisco.babycare.rc/pt.francisco.babycare.MainActivity` PID `5918`, `am force-stop`, relaunched PID `6091`).
- **Install-over-update:** **PASS** (`adb -e install -r` over installed RC succeeded and relaunched PID `6208` with package data preserved).
- **Encrypted export & re-import inside Android WebView:** **not tested** on `nurture35` in this headless ADB pass (tested in headless Chrome via `tests/browser/v70_encrypted_export_smoke.mjs` with 220/220 exact record count; field-by-field comparison in Windows RC pending Operator check).
- **Emulator cleanup:** Closed cleanly (`adb -e emu kill` -> `OK`).

## Known Limitations & Pending External Gates

- **Quick logging 360/390 px overflow:** Covered by `tools/capture_v70_screenshots.mjs` only (not yet inside CI `v70_companion_a11y_smoke.mjs`).
- **Nutrition chart screenshot (`04-nutrition-en-light-tablet.png`):** Cuts off above day labels in the captured PNG; day-label rendering fix is in `NutritionDashboard.tsx` and pending visual verification on RC.
- **Encrypted export field-by-field verification:** Browser test checks exact 220/220 count and presence of `ml`, duration, and diaper text in History; field-by-field comparison is pending Operator's Windows RC check.
- **Windows RC EXE:** Not installed or launched locally by the developer agent (reserved for Operator isolated verification).
- **External / Owner Gates:** Production Android release keystore, Windows code signing certificate, Google Play Console upload, Apple Developer / iOS build, legal/GDPR/clinical review, and production DB migration `0010` / Edge Functions deployment remain externally blocked pending owner authorization.
