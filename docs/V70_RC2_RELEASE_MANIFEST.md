# Nurture V7.0.0-rc.2 Release Manifest

- **Release Source Commit:** `7f4e802` (`feature/v70-commercial-launch-readiness`, PR #15)
- **Supersedes:** [V70_RC1_RELEASE_MANIFEST.md](V70_RC1_RELEASE_MANIFEST.md) (`7.0.0-rc.1`, commit `e1555f5`)
- **CI Status on `7f4e802`:** 7/7 PASS (`test`, `browser-smoke`, `real-schema-sync`, `v45-postgres-rls`, `edge-runtime-smoke`, `v45-shell-build`, `Cloudflare Pages` preview `4ef70b24-87bc-4d4c-a8f8-8fa1f359b883`)
- **Production Impact:** None (no production deploy, no migration 0010, no Edge Functions deploy, no `main` merge, no public OTA release)

## Build Artifacts (All Built From `7f4e802`)

| Artifact | Path | Bytes | SHA-256 | Version | versionCode | Package / App ID | Signing Status | Source Commit |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- |
| Web/PWA Synthetic Preview | `D:\Temp\nurture-v70-rc2-web-synthetic.zip` (Cloudflare Pages preview: `4ef70b24-87bc-4d4c-a8f8-8fa1f359b883`) | 5,883,276 | `ec2358e32a4788d857d90df805de4472d6a9fbbc2991d2046ac3c6cbe3947d89` | `7.0.0-rc.2` | N/A | Web/PWA synthetic preview | N/A (static web bundle) | `7f4e802` |
| Commercial Website Preview | `D:\AI Projects\Nurture\landing\index.html` | 3,542 | `674cdc479f0b48a0f96a841a8527831edbfacf9a5d6375c6310fec9b7dd58062` | Displays `V7.0.0-rc.1` (from `7f4e802`) | N/A | Static landing page | N/A | `7f4e802` |
| Windows RC Installer (NSIS) | `D:\AI Projects\Nurture\native\windows\dist\Nurture-RC-Setup-7.0.0-rc.2.exe` | 126,557,852 | `05da4d6cc140021576a324901d428311c057b1608402a43bb7b6381812542a9f` | `7.0.0-rc.2` | N/A | `pt.francisco.babycare.rc` (`Nurture RC`, `userData: AppData\Roaming\Nurture RC`, `updaterCacheDirName: nurture-babycare-rc-updater`, auto-update disabled) | Unsigned (private RC test build) | `7f4e802` |
| Android RC APK | `D:\AI Projects\Nurture\native\mobile\android\app\build\outputs\apk\debug\app-debug.apk` | 13,836,424 | `a13231fc4daab8ee6d46806043d9b3f34303e8e75b1013d451d58fa7c2bdb74b` | `7.0.0-rc.2` | `70001` | `pt.francisco.babycare.rc` | Debug-signed (`CN=Android Debug, O=Android, C=US`, SHA-256 `42f82c535c52e87f55601461c4f30216dd49eea4e55430990f118e7783f889bf`); side-by-side private RC test build | `7f4e802` |
| Android RC AAB | `D:\AI Projects\Nurture\native\mobile\android\app\build\outputs\bundle\debug\app-debug.aab` | 12,175,866 | `b7b15e9eb43358d1c473901f58a658539460c28b01de0a41d79271a700e1d07c` | `7.0.0-rc.2` | `70001` | `pt.francisco.babycare.rc` | **Debug-signed — NOT FOR GOOGLE PLAY** (`CN=Android Debug, O=Android, C=US`, SHA-256 `42f82c535c52e87f55601461c4f30216dd49eea4e55430990f118e7783f889bf`). Production release keystore is not present in this environment; no replacement key was created. | `7f4e802` |

## Acceptance Results (Verified by Operator, Synthetic Data Only)

- **Overall Status:** **ACCEPTED** as release candidate `7.0.0-rc.2` (release commit `7f4e802`) for synthetic-data testing. Not approved for production, Google Play, or real family data.
- **Artifact Integrity (Operator):** EXE, APK, AAB, and web zip hashes verified matching this manifest; CI green on `7f4e802` and `dea349b`.
- **Windows RC (`Nurture-RC-Setup-7.0.0-rc.2.exe`, run by Operator):**
  - Update from `rc.1` kept **57 of 57** records.
  - `rc.1` backup restored with `caregiver` preserved.
  - `rc.2` encrypted export -> clear -> restore produced **57 of 57** identical records across compared fields (`time`, `type`, `ml`, `minutes`, `method`, `diaper`, `growth`, `title`, `note`, `caregiver`), with no invented diaper values.
  - Native Save As dialog wrote a valid encrypted file.
  - Existing family app files unchanged (0 differences).
  - Visual confirmation of a Windows toast notification: not confirmed.
- **Android `nurture35` (`pt.francisco.babycare.rc`, `versionCode 70001`, run by Operator via WebView CDP):**
  - After reinstalling `rc.1`, restart persistence verified **57 of 57** records.
  - Install-over-update to `rc.2` (`versionCode 70001`) preserved **57 of 57** records.
  - Encrypted export through share sheet, wrong-password rejection, clear, and restore verified **57 of 57** records.
  - Notification permission denied: correct message shown.
  - Notification permission allowed: **PASS** with caveat (see Known Issue #1 below).
  - Existing family package (`pt.francisco.babycare`) untouched; emulator closed.

## Known Issues Recorded for Next Version (Non-Blocking for `rc.2`)

1. **Android first test notification:** The plugin opens the system "Alarms & reminders" screen without explanation and shows no message until the user returns, after which the notification is posted. Use an inexact notification for the test or explain the screen first.
2. **Android RC launcher label:** Currently labelled `"Nurture"`, identical to the family app; should be labelled `"Nurture RC"`.
3. **Backup restore timezone prompt:** Restoring the app's own backup asks for a timezone for each baby's birth time as free text; export the timezone with the backup or provide a selector.
4. **Clean-profile browser test (`tests/browser/v70_encrypted_export_smoke.mjs`):** Writes an object instead of the `[key, record]` array format used by the sync engine and does not assert 0 records after reload; fix in a future test-only commit.
5. **Windows Save As dialog title:** Displays an internal blob address in the dialog title.
6. **Commercial website preview (`landing/index.html`):** Still displays the `V7.0.0-rc.1` label at commit `7f4e802`; update in the next version.
