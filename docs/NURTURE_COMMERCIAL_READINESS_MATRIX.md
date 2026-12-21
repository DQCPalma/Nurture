# Nurture V7.0 — Commercial Readiness Matrix

| Platform | Implemented | Built (`9ff678c`) | Tested | Release-Ready | Blocked / Notes |
|---|---|---|---|---|---|
| **Web / PWA** | Yes (`7.0.0-rc.1`) | Yes (`PREFLIGHT OK`) | Yes (CI 7/7 + Synthetic + `axe-core` 0 violations) | RC Ready | `https://preview-v70-synthetic.nurture-beta.pages.dev` (`364445ca`, €0/mo) |
| **Windows (Electron)** | Yes (`7.0.0-rc.1`) | Yes (`Nurture-Setup-7.0.0-rc.1.exe`) | Bundle & version verified | Unsigned | SHA-256 `0A49B4F5...`; requires Authenticode cert for public release |
| **Android (Capacitor)** | Yes (`7.0.0-rc.1`, `versionCode 70000`) | Yes (`app-debug.apk` + `app-debug.aab`, `cd13609`) | Side-by-side (`pt.francisco.babycare.rc`) online/offline on `nurture35` (`adb -e`) | Debug-signed | APK `EFA02553...`, AAB `CDED405F...`; release keeps `pt.francisco.babycare` and needs original `v4.3.11` keystore |
| **iOS / iPadOS** | PWA + Capacitor prep | No IPA | Browser PWA | Interim PWA | Native IPA requires macOS + Xcode + Apple Developer Program |
| **Marketing Website** | Yes (`landing/index.html`) | Static HTML | Verified | Draft Ready | Synthetic content only; free Cloudflare Pages ready |
