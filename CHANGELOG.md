# Changelog

## 7.0.0-rc.2 — Backup Round-Trip Caregiver & Diaper Integrity Fix (not deployed to production)

- **Backup restore caregiver preservation (`app-v45/src/lib/parityBridge.ts`, `src/v44/sync/recordMapping.js`):** Preserves `caregiver` and `source` across all 4 record types during export and maps `source` back to `caregiver` on restore (compatible with already-exported backups).
- **No invented diaper values (`app-v45/src/lib/parityBridge.ts`):** Stops writing `pee: 'no'` / `poo: 'no'` when no diaper was recorded on sleep or feed records.
- **Reminders UI honesty (`app-v45/src/components/ParityTools.tsx`):** Shows persistent confirmation message on save/test and clarifies that automatic background OS scheduling is not yet enabled.
- **Synchronized `7.0.0-rc.2` metadata (`versionCode 70001`)** across Web/PWA, Windows RC, Android RC, and `release-manifest.json`.

## 7.0.0-rc.1 — Commercial Launch Readiness Candidate (superseded by 7.0.0-rc.2)

- **V6.0 Local-First AI Baby Companion (`src/v44/companion/aiCompanionEngine.js`):** Context engine separating facts/trends/observations/explanations, grounded local deterministic Q&A with exact dates/sources, versioned WHO/DGS/NHS/CDC knowledge base, 7 structured summaries, strict non-diagnostic/no-dosing safety boundary, zero external AI transmission.
- **V6.1 Proactive Intelligence (`src/v44/companion/proactiveEngine.js`):** Adaptive feeding window, diaper completeness, appointment reminders, quiet hours, snooze, acknowledgement, deduplication (`isMedicalFact: false`).
- **V6.3 / V6.4 Commercial & Legal Readiness:** [LEGAL_GDPR_MDR_CHECKLIST.md](docs/LEGAL_GDPR_MDR_CHECKLIST.md), [ASO_STORE_PACKAGE.md](docs/ASO_STORE_PACKAGE.md), static marketing landing page (`landing/index.html`), and living roadmap/execution/readiness docs.
- **Synchronized `7.0.0-rc.1` metadata** across Web/PWA, Windows Electron, Android Capacitor, and `release-manifest.json` (`tests/v60_v61_companion_proactive.mjs` 4/4 PASS).

## 5.5.1-rc.1 — Unified Execution & Final Migration Gate (not deployed to production)

- **Exact V4.3.11 CSV & Reconciliation (`src/v44/migration/universalReconciliation.js`):** Added full support for exact V4.3.11 Detailed, Growth, and Appointments CSV headers, UTF-8 BOM, quoted semicolon fields, Portuguese decimal commas, separate `Data`/`Hora`, `Europe/Lisbon` DST ambiguity flagging, date-only measurements without inventing times, PT record types/methods, `Sim`/`Não`/`Pouco`/`Duvidoso`/`Não registado`, stool color/consistency/temperature/provenance, malformed row capture, explicit source-to-target baby identity mapping (never matching by name alone), full-field duplicate vs conflict detection, daily-summary rejection, and PDF-assisted review (`tests/v55_universal_migration.mjs` 5/5 PASS).
- **UI Migration Wizard (`app-v45/src/components/ParityTools.tsx` & `parityBridge.ts`):** Integrated `universalReconciliation.js` directly into the existing 8-step migration wizard (accepting `.fcbackup`, `.vault.csv`, `.json`, `.csv`).

## 5.5.0-rc.1 — Unified Edition (not deployed to production)

- **Master Architecture (`docs/NURTURE_MASTER_ARCHITECTURE.md`):** Single source of truth covering GitHub branches/PRs, Supabase slot allocation (Slot 1 Nurture prod, Slot 2 ready to pause `nurture-staging` for NUMA), Cloudflare Pages, cross-platform readiness matrix, local Supabase setup, and 7 mandatory approval gates.
- **Universal Migration & Reconciliation (`src/v44/migration/universalReconciliation.js`):** Authoritative `.fcbackup` / `.vault.csv` / legacy JSON + supplemental Detailed/Growth/Appointments CSV support with daily-summary rejection, zero-vs-missing-vs-unknown fidelity, duplicate prevention, conflict detection, and reconciliation reports (`tests/v55_universal_migration.mjs` 5/5 PASS).
- **Centralized Release Manifest (`release-manifest.json`):** Tracks version `5.5.0-rc.1`, schema compatibility (`0001`–`0009`), platform readiness, legacy V4.3.12 recovery metadata, and rollback target (`07a8f3ba`).
- **Consolidated Cross-Platform Shell:** Synchronized `version.js` and `sw.js` to `5.5.0-rc.1`; isolated synthetic demo deployed at `preview-v55-synthetic.nurture-beta.pages.dev` (zero Supabase URLs/keys).

## 5.4.2-rc.1 — Hosted staging validation (not deployed to production)

- **Hosted staging (`nurture-staging` / `pbdzcvbwpjlydufwogik`):** applied 11 production-compatible migrations (`202612090001`–`202612100009`); migration `0010` and Edge Functions remain undeployed.
- **Auth hardening:** replaced deprecated `auth.email.enable_signup` with `auth.email.enabled = true`, kept `enable_confirmations = true`, and disabled public signup (`enable_signup = false`) and anonymous sign-in (`enable_anonymous_sign_ins = false`).
- **Hosted integration suite (`tests/live/v542_hosted_staging.mjs`):** 10/10 passed against hosted `nurture-staging` — Auth hardening, admin-provisioned synthetic caregivers, RLS/RPC-only writes, family bootstrap & invitations, two-caregiver sync, multi-family cross-tenant isolation, concurrent/offline writes with outbox preservation, V5.4 staging-only shared coordination + V4.9.2 old-client compatibility, Nutrition/Growth/Sleep/Family analytics, account switching, and access revocation.
- **Synthetic backup & recovery drill:** captured `public` schema snapshot outside the repo and verified delete-and-restore on `public.observations` (`deleted_rows=1, restored_rows=1`). Documented Free-plan DB vs Auth recovery limitations in `docs/RECOVERY_AND_ROLLBACK_RUNBOOK.md`.
- **Protected staging preview:** deployed `preview-v54-staging.nurture-beta.pages.dev` connected exclusively to `nurture-staging` (zero production URLs in bundle; offline synthetic demo preserved at `preview-v54-synthetic.nurture-beta.pages.dev`).

## 5.4.1-rc.1 — Private beta deployment preflight (not deployed)

- **Release gate:** shared handover notes, read confirmations and tasks are read-only for signed-in families unless the build sets `VITE_SHARED_COORDINATION=1`. A pre-5.4 client that deletes or rewrites the `[nurture:…]` prefix turns such a record into a plain note (the text is kept). Demo and signed-out use are unchanged.
- **Build safety:** `NURTURE_RELEASE=production` refuses to build without the Supabase settings or with the synthetic flag. `tools/release/preflight.mjs` checks a built `dist` (version, service-worker cache, precache list, Supabase URL, no service-role key) before deployment.
- **Runbooks:** corrected build commands, recorded the production rollback target, added the backup procedure and device checklist.

## 5.4.0-rc.1 — Consolidation & private beta release gate (not deployed)

One release containing V5.0–V5.3. No new product features.

- **Authorization:**
  - Unknown, malformed or revoked roles get no access, at the UI and in the engine. The server already refused them.
  - Membership remembered offline is labelled "access not confirmed" until the server confirms it.
  - Every write path (records, deletion, baby profiles) uses the same rule.
- **Sync honesty:** a sync counts as current only when everything was sent and nothing conflicted. Partial or failed syncs are never shown as current.
- **Data integrity:**
  - Tasks, handover notes and read confirmations are also kept in a note prefix, so editing them in V4.9.2–V5.3 no longer loses them.
  - Coordination data and references are validated; malformed data becomes a plain note.
  - Fixed: "transfer local records to family" dropped the time of observations, measurements and appointments, and dropped coordination and posture data.
  - Fixed: a feed with diaper "not recorded" was counted as a diaper change.
  - Nutrition, sleep, diaper, family, briefing and question totals now use the same 24 h window and agree.
- **Polish:** remaining hard-coded Portuguese toasts and labels translated; the Analytics and Family hubs load on demand.
- **Tests:**
  - `test_v54_consolidation.cjs`.
  - `tests/integration/v54_real_sync.mjs`: the real cloud adapter and sync engine against the real schema, on PostgreSQL 16 in CI and PGlite locally. Covers two caregivers, invitations, revocation, offline and interrupted sync, old/new clients, account switching, several families and the V4.9.2 upgrade.
- **Runbooks:** `docs/PRIVATE_BETA_UPGRADE_RUNBOOK.md`, `docs/RECOVERY_AND_ROLLBACK_RUNBOOK.md`.
- No migration, no Edge Function, no new service. Migration 0010 stays undeployed.

## 5.3.0-rc.1 — Family Intelligence (not deployed to production)

- **Accuracy corrections to V5.2:**
  - WHO percentiles and z-scores are labelled approximate, with a measured error bound checked against official WHO daily tables.
  - Length can be recorded as lying or standing; the WHO 0.7 cm offset is applied only when posture is known, and velocity is not calculated across a posture change.
  - Gaps between sleep records are no longer presented as awake time.
  - All 28 milestones re-checked against the CDC 2022 checklists; wrong, merged and misattributed items corrected.
- **Family hub:** overview per baby, caregiver handover with notes and read confirmation, daily/evening/weekly briefings, shared timeline, tasks, appointment preparation, 14-day calendar, sync status. PT-PT, EN and ES; Nurture Light and Orbit Dark.
- **Sharing:** copy, share or print only on an explicit tap. Name and notes are left out unless chosen.
- **Local questions:** fixed answers from local records with the records used. Not generative AI. Care-advice questions are declined.
- **Safety:** family and baby isolation by id, fail-closed access, read-only accounts blocked from writing in the app, possible duplicates flagged and never removed.
- **Storage:** coordination data uses existing `observations` records. No migration, no Edge Function change, no new service.
- **Tests:** `test_v53_family.cjs`, `tests/browser/v53_family_smoke.mjs`, and a CI job running all four browser smoke tests in Linux Chrome.
- Details and limitations: `docs/FAMILY_INTELLIGENCE_ARCHITECTURE.md`.

## 5.2.0-rc.1 — Growth & Development Intelligence (not deployed to production)

- **P0 V5.1 Nutrition Accuracy Gate:**
  - Historical `ml/kg` never uses future weight measurements; pre-birth days are excluded from missing-data statistics; days are never marked clinically complete solely from ≥3 feeds; observed zero, missing data, and unmeasured intake are distinguished across KPIs, charts, and accessibility labels; strict `babyId` isolation enforced; clinical reference metadata validated; remaining hardcoded UI strings translated.
- **P1 Growth Intelligence (`src/v44/intelligence/growthEngine.js`):**
  - Reuses verified WHO 2006 LMS tables (`www/intelligence.js` + `www/extended.js`, 0–60m, no extrapolation) for weight, length/height, and head circumference percentiles & z-scores, preterm corrected age, growth velocity (`g/day`, `g/week`, `cm/month`), weight change since birth, and invalid/duplicate/inconsistent measurement handling.
- **P2 Sleep Intelligence (`src/v44/intelligence/sleepEngine.js`):**
  - Rolling 24h & calendar-day sleep, day/night split, episode counts, longest stretch, wake windows, 3/7/14/30d trends, overlap merging, and ongoing timer support (strictly descriptive).
- **P3 Diaper & Care (`src/v44/intelligence/diaperEngine.js`):**
  - Wet/dirty/mixed counts from standalone and feed-attached diapers, rolling 24h & calendar summaries, trends, and descriptive feed pairing (non-diagnostic).
- **P4 Development Milestones (`src/v44/intelligence/milestonesRegistry.js`):**
  - Versioned CDC 2022 + WHO 2006 educational milestone registry across Motor, Communication, Social, and Cognitive categories with corrected-age context and optional caregiver observations saved in existing `observations` records (no DB migration).
- **P5 Integrated Intelligence & P6 UX (`integratedIntelligence.js`, `GrowthDevelopmentHub.tsx`):**
  - Unified local multi-domain intelligence hub with interactive WHO SVG growth charts, velocity dashboard, sleep/diaper analytics, milestone explorer, unified daily/weekly summaries, and complete PT-PT/EN/ES translations.
- **P7 Tests & Docs:**
  - Added `test_v52_growth_dev.cjs` (9 suites including official WHO 2006 test vectors and P0 regressions), `tests/browser/v52_growth_dev_smoke.mjs` (3 headless Chrome checks), and `docs/GROWTH_DEVELOPMENT_ARCHITECTURE.md`.

## 5.1.0-rc.1 — Nutrition & Feeding Intelligence (not deployed to production)

- **P0 Release housekeeping:**
  - Fixed the isolated V4.9.2 hotfix CI version assertion (`hotfix/v491-local-data`, commit `bd46fc5`).
  - Verified pending legitimate outbox operations remain preserved across `clearLocalRecords()` while legacy `wipe-` tombstones remain quarantined.
  - Enforced structural synthetic preview isolation (`VITE_SYNTHETIC_PREVIEW=1` + `syntheticOnly` cloud adapter guard) so synthetic previews cannot connect to the production database.
  - Updated stale V5.0 release documentation (`docs/V50_COMMERCIAL_EDITION.md`, `docs/INTELLIGENCE_ARCHITECTURE.md`).
- **P1 Nutrition Intelligence Engine (`src/v44/intelligence/nutritionEngine.js`):**
  - Deterministic, offline-first analytics: rolling 24 h vs. calendar-day intake, formula/expressed/breastfeeding/mixed feeding (never estimating breastfeeding ml), daily ml and ml/kg using latest valid weight, average volume/frequency/intervals, 3/7/14/30-day trends, day/night split, descriptive historical weight × intake pairing, missing/incomplete day and stale-weight detection, preterm corrected age, and IANA timezone/DST accuracy.
- **P2 Evidence-based clinical knowledge registry (`src/v44/intelligence/nutritionKnowledge.js`):**
  - Versioned (`2026.12-v5.1`) educational registry citing WHO, NHS, AAP, ESPGHAN, and Portuguese DGS with publication date, population, applicability, and limitations; strictly non-prescriptive and non-diagnostic.
- **P3 Local explainable insights (`src/v44/intelligence/nutritionInsights.js`):**
  - Transparent PT-PT / EN / ES-ES insights validated against `IntelligenceContracts.validateInsight` with expandable underlying data and record counts. Zero external AI APIs.
- **P4 Nutrition Dashboard (`app-v45/src/components/NutritionDashboard.tsx`):**
  - Responsive mobile/tablet/desktop dashboard in Nurture Light and Orbit Dark with interactive period/metric charts, day inspector, feeding timeline, weight-adjusted analytics, daily/weekly summaries, clearly separated clinical references, and complete PT/EN/ES translations.
- **P5 Tests & docs:**
  - Added `test_v51_nutrition.cjs` (10 suites) and `tests/browser/v51_nutrition_smoke.mjs` (4 headless Chrome checks across PT/EN/ES and mobile/tablet/desktop), plus `docs/NUTRITION_ARCHITECTURE.md`.
  - No production database migrations, no Edge Function deployments, no external AI, no paid infrastructure.

## 5.0.1

- Keeps the V4.9.2 local-data hotfix. Existing outboxes are preserved and prior device-wipe operations are excluded from remote sync.
- Restricts Web Push endpoints and family event contents, claims reminders before delivery and checks current recipient access.
- Serializes account deletion, checkpoints database work and verifies lost-response retries.
- Checks migrated content against actual family rows. Adds a synthetic PostgreSQL restore drill and Edge Runtime checks.
- Translates additional backup, privacy and notification controls in Portuguese, English and Spanish.

## 5.0.0-rc.1 — Commercial Edition (not deployed)
- Server-side account deletion: Edge Function `delete-account` + atomic `nurture_admin_purge_account_data` (migration 0010); re-authentication, confirmation, idempotency, rate limit, sole-owner protection, retry-safe; client scope explanation and local cache purge.
- Standards-based Web Push boundaries: per-device subscriptions, delivery ledger (scheduled/delivered/acknowledged/expired/failed), time-zone quiet hours, dedupe, invalid-subscription cleanup, generic payloads, `send-push` dispatcher, SW push handlers. Physical-device delivery NOT verified.
- Encrypted backup tool with integrity manifest and isolated SQLite restore + reconciliation (`tools/backup`).
- Fix: "Delete local data" no longer queues sync deletes that could erase shared family records.
- UX: What's New, version card, JSON data export, accessibility (skip link, focus, reduced motion), desktop grid, 70+ strings now translated PT/EN/ES.
- Product Intelligence contracts (evidence, age, non-diagnostic guards); store listing/privacy drafts; sanitised live acceptance scripts; docs/TESTING.md.

## 4.3.1 — Git baseline / Nurture branding
- Imported the complete V4.3.1 code and historical technical docs.
- Changed visible product name and app metadata to Nurture; preserved compatibility identifiers.
- Added Git ignore rules, contributor/agent guide, roadmap, architecture and automated CI.
- Sanitized test fixtures that overlapped with the original pilot's birth details.
- No new claim of clinical validation, actual remote deployment or native release.

Earlier release notes: V41.md, V42.md, V43.md, HOTFIX_V431.md.

## 4.3.2 — demo + native builds
- Added `demo/` with synthetic-data browser demo builder.
- First Windows installer (unsigned) and Android debug APK built locally; not validated on physical devices. See demo/README.md.

## 4.3.2 — document import
- New "Importar documentos": local PDF/DOCX/text parsing that proposes profile, growth and calendar updates for review (docs/DOCUMENT_IMPORT.md). No network/AI use; clinical plan never auto-changed.
- GitHub Pages auto-deploy of the synthetic demo on push to main.

## 4.3.2 — OCR
- Local OCR (tesseract.js 5.1.1, Portuguese) for photos and scanned PDFs in document import. Verified in Chrome via server.py and in the packaged Windows app; Android APK built but not run on a device.

## 4.3.3 — in-app updates + Android full screen
- Settings → "Atualizações": Windows updates via electron-updater (GitHub Releases); Android updates the web part over the air (@capgo/capacitor-updater 8.54.2, SHA-256 checked, only from this repo's releases) and falls back to the APK when native code changed (`native/mobile/min-native.txt`); web reloads.
- Android: immersive full screen (status/navigation bars hidden, swipe to reveal).
- Android APK now signed with a persistent release key kept outside the repo (~/.nurture-signing). One-time reinstall needed from earlier debug APKs.
- `scripts/release.sh` builds and publishes all artifacts.

## 4.3.4 — update confirmation
- After an in-app update the app confirms the new version. Web-only change (Android updates over the air, no reinstall).

## 4.3.5 — diary import
- Document import now reads informal feeding diaries: time blocks ("22h15"), "Bebeu N", free-text poo/pee ("Coco - sim", "xixi pouco", "dúvida se fez xixi", "n/a"), day headers ("1 DEZ"), midnight rollover, unlabeled name/birth time/birth weight. Day headers inconsistent with the time sequence are resolved forward and flagged in the review.
- An empty profile (no records) is updated instead of creating a second profile.

## 4.3.6 — join merges instead of replacing
- Signing in / joining a family from a device that already has records now merges them into the family (baby matched by name or birth day, duplicates by baby+type+time skipped, empty default profile dropped) instead of replacing local history. `FCMerge.adopt`, tested in test_merge.cjs and end-to-end with two synthetic caregivers.

## 4.3.7 — Google Play store edition (local-only)
- New store build (`scripts/build-store-android.sh`, app ID `io.github.dqcpalma.nurture`): local-only, no family server, no push, no in-app updater, no exact-alarm permission; AAB for Play App Signing. Tested on the Android 15 emulator; not yet submitted to Google Play.
- First-run onboarding (all builds): baby profile + mandatory "not a medical device / keep an independent alarm" acknowledgement.
- Adaptive vector launcher icon and notification icon (Android 8+).
- Privacy policy (PT/EN) on GitHub Pages at `/privacy/`; store listing texts and graphics in `store/`; guide in docs/STORE_RELEASE.md.
- Private Android app: capgo updater telemetry explicitly disabled (`statsUrl/updateUrl/channelUrl` empty) — needs the 4.3.7 APK (min-native 4.3.7).
- Fixed "1 meses"/"1 dias" age wording.

## 4.3.8 — Family Push working
- Android (private app): Firebase Cloud Messaging configured (project credentials kept outside the repo); FCM delivery verified on the Android 15 emulator. Push re-enabled automatically on launch.
- iPhone / home-screen web app: new Web Push channel (VAPID, RFC 8291), generic text only; real delivery verified to a test Chrome via Google's push service. Needs iOS 16.4+ with Nurture on the home screen.
- Server: additive tables `web_devices`/`web_push_queue`; `/api/webpush/*` restricted to known push services. Push worker runs as scheduled task `NurturePushWorker`.
- Windows: family session now kept by default (DPAPI, opt-out available) so updates/restarts no longer log out; background sync every minute from the tray with a desktop notification for new family records.
- Android: session survives closing the app (app-private storage).
- See docs/FAMILY_PUSH.md. Push is not an alarm; keep an independent alarm.

## 4.3.9 — Premium PDF report and CSV export
- New "Relatórios e exportação" (Definições → Exportar CSV / Relatório, Saúde → Gerar relatório):
  - period choice: 7/14/30 days, 3 months, all, or custom.
  - **PDF report** generated on the device with jsPDF 3.0.1 and Inter (OFL), styled like the app. It includes:
    - cover and profile;
    - 8 KPI tiles;
    - feeding, diaper and sleep charts and a 24 h feeding pattern;
    - growth chart with WHO 2006 z-curves (only when sex and term gestation are recorded) and a percentile table;
    - daily summary, appointments, health records, the clinical plan transcribed verbatim, observations and the paginated detailed history;
    - page numbers and the disclaimer.
  - **CSV**: 4 datasets (records, daily summary, growth with WHO percentiles, appointments) for Excel PT: `;` separator, decimal comma, UTF-8 BOM, protected against formula injection.
- Native saving:
  - Windows: "Save as" dialog; the PDF opens after saving.
  - Android: Android share sheet (Print, Drive, e-mail, WhatsApp) via @capacitor/filesystem and @capacitor/share; needs the 4.3.9 APK.
  - iPhone and browsers: system share or download.
- Previously "Relatório" used window.print and CSV used `<a download>`, which do not work in the Android app or the iPhone web app.
- Tests: test_report.cjs (data, KPIs, CSV, WHO percentiles, full PDF render with embedded font).

## 4.3.11 — Today follows synced days
- After a sync brought newer days from another caregiver, "Hoje", the cards and the 7-day chart stayed on the day that was latest when the app opened. They now move to the newest day, unless you were deliberately viewing an older one.

## 4.3.10 — Windows sign-in again and family server reliability
- Windows: an expired family session showed "Offline" and "Sincronizar" did nothing. Errors thrown across Electron's contextBridge lose `status`, so the 401 was read as a network failure and the "Reentrar" button never appeared. `FCTransport.call` now returns the raw result and the app builds the error itself, so it shows "Sessão expirada" and "Reentrar".
- `Instalar_Privado_V43.ps1 -AutoStart` now starts the server with no console window (`wscript` + `hidden.vbs` + `server.cmd`, log `server.log` next to the database). Previously, closing the visible console stopped the server, and the apps stayed on old data with "Offline".
- 5-minute watchdog trigger (`MultipleInstances IgnoreNew`): restarts the server only if it has stopped.

## 4.4.0-foundation (draft) — Commercial Cloud Foundation & Safe Legacy Migration
- **Supabase / PostgreSQL migrations (`supabase/migrations/`):** schema for `profiles`, `families`, `family_memberships`, `caregiver_invitations`, `babies`, `care_records`, `growth_measurements`, `appointments`, `observations`, and `sync_metadata`; strict family-isolated RLS with `FORCE ROW LEVEL SECURITY` and anti-privilege-escalation trigger; incremental sync RPCs (`nurture_pull_changes`, `nurture_upsert_care_record`) supporting stable IDs, revisions, tombstones, and idempotency keys.
- **Executable RLS SQL tests (`supabase/tests/rls_and_sync_test.sql`):** synthetic tests for family isolation, anti-escalation, read-only viewer, cross-family baby rejection, idempotency, and tombstones (prepared for PostgreSQL/Supabase; not executed locally without `psql`).
- **Safe legacy migration (`src/v44/migration/legacyMigration.js`):** read-only preview for plain JSON and encrypted `FCVault` backups; preserves all IDs, raw timestamps, categories, and payloads; never auto-merges babies by name or drops shared-timestamp records; flags missing/ambiguous timezones and invalid/duplicate IDs; blocks upload without explicit authorization.
- **Modular frontend boundaries (`src/v44/`):** decoupled domain, migration, local persistence (IndexedDB + legacy `localStorage`), auth, and incremental sync modules; preserves Nurture Light + Orbit Dark and leaves V4.3.11 `www/` and private server untouched.
- **Interactive demo (`demo/v44-foundation.html` → `demo/dist/v44/`):** 100% synthetic browser demo distinguishing functional local migration/sync engines from simulated Zero-Setup cloud auth/transport.
