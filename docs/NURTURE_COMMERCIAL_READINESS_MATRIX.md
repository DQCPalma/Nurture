# Nurture V7.0 — Commercial Readiness Matrix

| Platform | Implemented | Built (`533b5c8`) | Tested | Release-Ready | Blocked / Notes |
|---|---|---|---|---|---|
| **Web / PWA** | Yes (`7.0.0-rc.1`) | Yes (`PREFLIGHT OK`) | Yes (CI 7/7 + Synthetic) | RC Ready | `https://preview-v70-synthetic.nurture-beta.pages.dev` (`662a9bdb`, €0/mo) |
| **Windows (Electron)** | Yes (`7.0.0-rc.1`) | Yes (`Nurture-Setup-7.0.0-rc.1.exe`) | Bundle & version verified | Unsigned | SHA-256 `f95cabb4...`; requires Authenticode cert for public release |
| **Android (Capacitor)** | Yes (`7.0.0-rc.1`) | Yes (`app-debug.apk` + `app-debug.aab`) | Installed & launched on `nurture35` (`adb -e`) | Debug-signed | APK `903c8352...`, AAB `4a6db135...`; release signing needs original `v4.3.11` keystore & `versionCode > 40311` |
| **iOS / iPadOS** | PWA + Capacitor prep | No IPA | Browser PWA | Interim PWA | Native IPA requires macOS + Xcode + Apple Developer Program |
| **Marketing Website** | Yes (`landing/index.html`) | Static HTML | Verified | Draft Ready | Synthetic content only; free Cloudflare Pages ready |
