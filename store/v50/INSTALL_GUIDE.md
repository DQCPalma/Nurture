# Installing Nurture (V5.0 release candidate)

## Web / PWA (all platforms) — recommended for the beta
| Platform | Steps | Notifications |
|---|---|---|
| Android (Chrome) | Open the app URL → **Install** button in More, or ⋮ → *Install app* | Supported after enabling in More → Notifications |
| iPhone / iPad (Safari, iOS/iPadOS 16.4+) | Share → **Add to Home Screen** → open from the Home Screen icon | Only for the Home Screen app, not inside Safari tabs |
| Windows / macOS / Linux (Chrome, Edge) | Install icon in the address bar, or More → Install | Supported while the browser is allowed to run in the background |

Updates: when a new version is ready, More shows **Update to the new version**. The service worker replaces the
cached shell, and data stays on the device. What's New appears once after each update.

## Android app (Capacitor) — `native/mobile/`
Not built for this RC. See `docs/NATIVE_BUILD.md` and `docs/STORE_RELEASE.md`. Production signing needs the
owner's upload key (never committed).

## Windows desktop (Electron) — `native/windows/`
Not built for this RC. Unsigned builds show a SmartScreen warning. A code-signing certificate is a launch gate
and was not purchased.

## iOS app
Requires an Apple Developer Program membership (not purchased) and a macOS build machine
(`.github/workflows/ios.yml` covers the CI path). Until then, use the Home Screen web app.

## Support checklist for parents
1. You can start without an account. Data then stays on this device only.
2. Before changing phones, use More → backups / Export my data.
3. Keep an independent alarm for feeds. Reminders can be delayed.
