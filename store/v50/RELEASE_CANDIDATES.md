# Nurture 5.0.0-rc.1 — Release candidate status per platform

| Platform | Artifact | Status | Blocking before public release |
|---|---|---|---|
| Web/PWA | `app-v45/dist` (Vite build) | Built locally. Synthetic preview on a Cloudflare branch alias. Production beta unchanged | Apply `0010` + deploy functions (CTO approval); live acceptance with synthetic users; physical push tests |
| Android | Capacitor (`native/mobile`) | Not rebuilt (cost policy: no full native builds) | Play Console account, upload key, Data safety form, Health apps declaration, legal review |
| iOS | Capacitor / Home Screen PWA | Home Screen PWA available. No native build | Apple Developer Program, macOS build, App Privacy, in-app deletion (done in code), review notes |
| Windows | Electron (`native/windows`) | Not rebuilt | Code-signing certificate; Microsoft Store listing |

## Gate checklist (all must be ✅ before store submission)
- [ ] Legal review: privacy policy, terms, data processing (Supabase, Cloudflare), store disclosures (`PRIVACY_DISCLOSURES.md`)
- [ ] Trademark clearance for "Nurture" (EUIPO/INPI/USPTO) and store-name conflict check
- [ ] Migration `0010` applied after a verified backup (`docs/BACKUP_AND_RECOVERY.md`)
- [ ] `delete-account` deployed; live test with disposable accounts (owner, shared caregiver, blocked sole owner)
- [ ] `send-push` deployed with VAPID and a dispatch secret; webhook + cron configured
- [ ] Physical devices: Android Chrome PWA, iPhone Home Screen PWA (iOS 16.4+), Windows Edge. Record "accepted"
      vs "displayed" vs "acknowledged" for each
- [ ] Accessibility pass with a screen reader (TalkBack, VoiceOver, NVDA)
- [ ] Remaining PT-only tool cards translated (`docs/V50_COMMERCIAL_EDITION.md` §7)
- [ ] Store screenshots re-captured at each store's exact sizes (synthetic demo only)
