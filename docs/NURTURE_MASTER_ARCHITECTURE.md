# Nurture — Master Architecture & Single Source of Truth (V5.5.0-rc.1)

**Status:** Release Candidate (`feature/v55-unified-edition`)  
**Repository:** `DQCPalma/Nurture` (`D:\AI Projects\Nurture`)  
**Cost Target:** €0/month additional hosted infrastructure

---

## 1. Master Inventory (P0 Audit)

### GitHub Branches, PRs & Releases
- **Consolidated V5.5 RC:** `feature/v55-unified-edition` (consolidates V4.4–V5.4.2 stacked PRs #1–#12).
- **Legacy Recovery Hotfix (independent):** `hotfix/v4312-backup-recovery` (Draft PR #13 @ `b9692e4`, branched from `v4.3.11` `8c3e9fd`). Preserved independently until Francisco's real records are recovered and reconciled.
- **Latest Published Native Release:** `v4.3.11` (`Nurture-4.3.11.apk`, `Nurture-Setup-4.3.11.exe`, `nurture-web-4.3.11.zip`).
- **Protected Production Pages Branch:** `feature/v48-live-cloud-beta` (live V4.9.2 deployment `07a8f3ba-650c-4f83-b3a7-47a8d352e06b`). Never push directly without approval.

### Hosted Infrastructure & Supabase Slot Allocation (P6)
| Service | Identifier | Region / Role | Status / Action |
|---|---|---|---|
| Supabase Slot 1 | `nurture-beta` (`qzzjiwlicwqiszvlwcyu`) | `eu-west-3` · **Production** | Active, migrations `0001`–`0009` (`0010` undeployed). Permanent Nurture DB. |
| Supabase Slot 2 | `nurture-staging` (`pbdzcvbwpjlydufwogik`) | `eu-central-1` · **Staging** | Active, validated 10/10 hosted tests. **Ready to pause** (on approval) to release Slot 2 for **NUMA**. |
| Supabase Paused | `Orbit` (`pitixyiyvqdybktatarq`) | `eu-central-1` | Inactive / paused. |
| Cloudflare Pages | `nurture-beta` | Global Edge | Canonical web/PWA host (€0/mo). Production: V4.9.2 (`07a8f3ba`). Staging: `preview-v54-staging`. Synthetic: `preview-v55-synthetic`. |
| Local Checkouts | `D:\AI Projects\Nurture`, `D:\AI Projects\Nurture-Staging` | Windows host | `wsl.exe` present; Docker Desktop & Android SDK (`adb`/`sdkmanager`) not yet installed on host. |

### Native App IDs, Storage & Update Mechanisms
- **Android (`pt.francisco.babycare`):** Capacitor WebView (`https://localhost`, `androidScheme: "https"`). Legacy V4.3.11 stores state in `localStorage['francisco-care-v1']`. Web-only OTA via `@capgo/capacitor-updater` (`minNative: 4.3.9`). Native sharing via `window.NurtureShare.share` (`.pdf`/`.csv` regex).
- **Windows:** Electron (`electron-updater` via GitHub Releases `latest.yml`). Isolated from Android OTA (`minNative` / platform checks in `updates.js`).
- **iOS / iPadOS:** Capacitor target requires macOS + Xcode + Apple Developer signing; unified installable PWA is the active interim iOS/iPadOS delivery.
- **Modern V5.5 Storage:** IndexedDB (`nurture-universal-local`) with per-account/family namespaces (`acct:<uid>:fam:<fid>`) and incremental outbox sync (`src/v44/sync/incrementalSync.js`).

---

## 2. Unified Product Architecture (P4 & P5)

One shared React 19 / TypeScript shell (`app-v45/`) + deterministic local domain engines (`src/v44/`):
- **Themes & Locales:** Nurture Light, Orbit Dark; PT-PT, EN, ES.
- **Intelligence Engines (100% local, zero external AI):** Nutrition (`nutritionEngine.js`), WHO 2006 Growth (`growthEngine.js`), Sleep (`sleepEngine.js`), Diaper (`diaperEngine.js`), CDC/WHO Milestones (`milestonesRegistry.js`), Family & Handover (`familyEngine.js`).
- **Security & Privacy:** RLS + RPC-only writes (`0001`–`0009`), `beta_allowlist`, zero service-role keys in client builds, shared coordination gated off in production until all caregiver devices run ≥ 5.4.

### Cross-Platform Readiness Matrix
| Platform | Delivery | Current Status |
|---|---|---|
| **Web / PWA** | Cloudflare Pages (`app-v45/dist`) | **Ready** — built, preflight-verified, synthetic demo live. |
| **Android** | Capacitor (`pt.francisco.babycare`) | **Source Ready** — V4.3.12 OTA ZIP staged (`41a2c9b0...`); live device/emulator OTA test pending local Android SDK or spare device. |
| **Windows** | Electron (`native/windows/`) | **Source Ready** — installable package build pending V5.5 sign-off. |
| **iOS / iPadOS** | Installable PWA (interim) | **PWA Ready** — native IPA requires macOS + Xcode + Apple signing. |

---

## 3. Legacy Data Preservation & Universal Migration (P1–P3)

- **Authoritative Source:** AES-256-GCM encrypted backup (`.fcbackup` or `.vault.csv` via V4.3.12 native Share / clipboard fallback).
- **Supplemental / Emergency Sources:** Legacy JSON, Detailed Nurture CSV (`nurture-registos.csv`), Growth CSV, Appointments CSV. Daily summary CSVs are **never** imported as individual care events.
- **Reconciliation Engine (`src/v44/migration/legacyMigration.js`):** Read-only preview, stable deterministic IDs, duplicate prevention, idempotent re-imports, timezone preservation, missing-vs-zero-vs-unknown fidelity, source provenance, and post-import reconciliation report.

---

## 4. Local Supabase Development Environment (P6)

To replace hosted `nurture-staging` at €0/month (reusable for Nurture, NUMA, and future projects):
1. Install Docker Desktop (WSL2 backend, data root on `D:\DockerData` to keep `C:` and OneDrive clean).
2. Use `npx supabase start` with isolated per-project ports in `supabase/config.toml` (e.g., Nurture `54321–54324`, NUMA `54421–54424`).
3. Apply migrations `0001`–`0009` and seed synthetic fixtures (`tests/integration/v54_real_sync.mjs` runs against both PGlite WASM without Docker and local PostgreSQL with Docker).
4. **Pausing `nurture-staging`:** Pausing a Free-plan project frees the active project slot for NUMA while retaining data for reactivation (subject to Supabase Free-plan retention policy; export synthetic fixtures before pausing). **Requires explicit Approval Gate #5.**

---

## 5. Mandatory Approval Gates

1. Updating or modifying Diogo's physical Android Fold.
2. Importing or modifying real production records.
3. Promoting V5.5 to production.
4. Publishing public OTA or store releases.
5. Pausing or deleting hosted infrastructure (`nurture-staging`).
6. Purchasing services or increasing spending limits.
7. Merging the consolidated release into `main` / production branch.
