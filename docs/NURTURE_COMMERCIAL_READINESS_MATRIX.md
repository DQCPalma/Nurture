# Nurture V7.0 — Commercial Readiness Matrix

| Platform | Implemented | Built | Tested | Release-Ready | Blocked / Notes |
|---|---|---|---|---|---|
| **Web / PWA** | Yes (`7.0.0-rc.1`) | Yes (`PREFLIGHT OK`) | Yes (CI + Synthetic) | RC Ready | Deployed to `preview-v70-synthetic.nurture-beta.pages.dev` (€0/mo) |
| **Windows (Electron)** | Yes (`7.0.0-rc.1`) | Built at `97718bf` (`0138bf71...`) | Startup/bundle verified | Unsigned | NSIS EXE; requires Authenticode cert & V7.0 rebuild |
| **Android (Capacitor)** | Yes (`7.0.0-rc.1`) | Built at `97718bf` (`cafe3199...`) | `nurture35` online/offline PID verified | Debug-signed | Release APK/AAB requires original `v4.3.11` keystore & `versionCode > 40311` |
| **iOS / iPadOS** | PWA + Capacitor config | No IPA | Browser PWA | Interim PWA | Native IPA requires macOS + Xcode + Apple Developer Program |
| **Marketing Website** | Yes (`landing/index.html`) | Static HTML | Local verified | Draft Ready | Synthetic content only; deployable on free Cloudflare Pages |
