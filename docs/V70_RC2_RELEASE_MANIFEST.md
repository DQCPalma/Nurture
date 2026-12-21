# Nurture V7.0.0-rc.2 Release Manifest

- **Release Source Commit:** `7f4e802` (`feature/v70-commercial-launch-readiness`, PR #15)
- **Supersedes:** [V70_RC1_RELEASE_MANIFEST.md](V70_RC1_RELEASE_MANIFEST.md) (`7.0.0-rc.1`, commit `e1555f5`)
- **CI Status on `7f4e802`:** 7/7 PASS (`test`, `browser-smoke`, `real-schema-sync`, `v45-postgres-rls`, `edge-runtime-smoke`, `v45-shell-build`, `Cloudflare Pages` preview `4ef70b24-87bc-4d4c-a8f8-8fa1f359b883`)
- **Production Impact:** None (no production deploy, no migration 0010, no Edge Functions deploy, no `main` merge, no public OTA release)

## Build Artifacts (All Built From `7f4e802`)

| Artifact | Path | Bytes | SHA-256 | Version | versionCode | Package / App ID | Signing Status | Source Commit |
| --- | --- | ---: | --- | --- | --- | --- | --- | --- |
| Web/PWA Synthetic Preview | `D:\Temp\nurture-v70-rc2-web-synthetic.zip` (Cloudflare Pages preview: `4ef70b24-87bc-4d4c-a8f8-8fa1f359b883`) | 5,883,276 | `ec2358e32a4788d857d90df805de4472d6a9fbbc2991d2046ac3c6cbe3947d89` | `7.0.0-rc.2` | N/A | Web/PWA synthetic preview | N/A (static web bundle) | `7f4e802` |
| Commercial Website Preview | `D:\AI Projects\Nurture\landing\index.html` | 3,542 | `674cdc479f0b48a0f96a841a8527831edbfacf9a5d6375c6310fec9b7dd58062` | `7.0.0-rc.2` | N/A | Static landing page | N/A | `7f4e802` |
| Windows RC Installer (NSIS) | `D:\AI Projects\Nurture\native\windows\dist\Nurture-RC-Setup-7.0.0-rc.2.exe` | 126,557,852 | `05da4d6cc140021576a324901d428311c057b1608402a43bb7b6381812542a9f` | `7.0.0-rc.2` | N/A | `pt.francisco.babycare.rc` (`Nurture RC`, `userData: AppData\Roaming\Nurture RC`, `updaterCacheDirName: nurture-babycare-rc-updater`, auto-update disabled) | Unsigned (private RC test build) | `7f4e802` |
| Android RC APK | `D:\AI Projects\Nurture\native\mobile\android\app\build\outputs\apk\debug\app-debug.apk` | 13,836,424 | `a13231fc4daab8ee6d46806043d9b3f34303e8e75b1013d451d58fa7c2bdb74b` | `7.0.0-rc.2` | `70001` | `pt.francisco.babycare.rc` | Debug-signed (`CN=Android Debug, O=Android, C=US`, SHA-256 `42f82c535c52e87f55601461c4f30216dd49eea4e55430990f118e7783f889bf`); side-by-side private RC test build | `7f4e802` |
| Android RC AAB | `D:\AI Projects\Nurture\native\mobile\android\app\build\outputs\bundle\debug\app-debug.aab` | 12,175,866 | `b7b15e9eb43358d1c473901f58a658539460c28b01de0a41d79271a700e1d07c` | `7.0.0-rc.2` | `70001` | `pt.francisco.babycare.rc` | **Debug-signed — NOT FOR GOOGLE PLAY** (`CN=Android Debug, O=Android, C=US`, SHA-256 `42f82c535c52e87f55601461c4f30216dd49eea4e55430990f118e7783f889bf`). Production release keystore is not present in this environment; no replacement key was created. | `7f4e802` |

## Android Emulator Acceptance (`nurture35`, `adb -e` only)

- **Emulator boot & cleanup:** Booted cleanly (`sys.boot_completed=1`) and closed cleanly (`adb -e emu kill` -> `OK`).
- **WebView CDP automation (Steps 1–4: rc.1 data creation & restart persistence, rc.1 -> rc.2 `-r` upgrade data preservation, encrypted export/clear/re-import, in-app notification permission allow/deny):** **not tested** — `webview_devtools_remote_<pid>` did not expose a CDP target on `rc.1` (`AssertionError: WebView CDP target not found`), so headless WebView value readback could not be completed without modifying native code.
- **Family package isolation:** `pt.francisco.babycare` was never touched, uninstalled, or cleared.
