# Nurture V7.0 — Master Roadmap

**Branch:** `feature/v70-commercial-launch-readiness` (from verified V5.5.1-rc.1 `97718bf`, PR #14; PR #13 preserved at `b9692e4`)  
**Cost Target:** €0/month additional hosted infrastructure

| Phase | Milestone | Status | Evidence / Notes |
|---|---|---|---|
| **A** | V5.5 Stable — Universal Migration Wizard & Recovery | **DONE** | Exact V4.3.11 CSVs + `.vault.csv`/`.fcbackup`/JSON, explicit baby mapping, sourceHash binding (`v55_universal_migration.mjs` 6/6 PASS); V4.3.12 OTA remains gated on public release |
| **B** | V5.6 Cross-Platform & Design System | **PARTIAL** | Web/PWA `7.0.0-rc.1` built & deployed; Windows EXE (`0138bf71...`) & Android APK (`cafe3199...`) built & verified at `97718bf` (V7.0 binary rebuilds pending); iOS PWA interim (native IPA requires macOS/Xcode) |
| **C** | V6.0 AI Baby Companion (Local-First Hybrid) | **DONE (Engine)** | `src/v44/companion/aiCompanionEngine.js` (facts/trends/obs/explanations, grounded Q&A, WHO/DGS/NHS/CDC KB, 7 summaries, non-diagnostic boundary, `externalAiUsed: false`, 4/4 PASS) |
| **D** | V6.1 Proactive Intelligence | **DONE (Engine)** | `src/v44/companion/proactiveEngine.js` (adaptive feeding window, diaper gap, appointments, quiet hours, snooze, ack, dedup, `isMedicalFact: false`) |
| **E** | V6.2 Family & Roles | **DONE (Baseline)** | Multi-caregiver sync, roles, handover, tasks, conflict/offline preservation verified (`v54_real_sync.mjs` 13/13 PASS) |
| **F** | V6.3 Security, Privacy, A11y & Performance | **DONE (Checklist/Tests)** | `docs/LEGAL_GDPR_MDR_CHECKLIST.md`, RLS/RPC 0001–0009 verified, 26,280-record perf test <175ms |
| **G** | V6.4 Commercial, i18n, Landing & ASO | **DONE (Drafts/Static)** | `docs/ASO_STORE_PACKAGE.md`, `landing/index.html` (Nurture Light/Orbit Dark, synthetic), mocked entitlements, PT-PT/EN/ES verified |
| **H** | V7.0.0-rc.1 Integration, Preview & CI | **DONE (RC)** | Synchronized `7.0.0-rc.1`, `preview-v70-synthetic.nurture-beta.pages.dev`, consolidated Draft PR, GitHub CI |
