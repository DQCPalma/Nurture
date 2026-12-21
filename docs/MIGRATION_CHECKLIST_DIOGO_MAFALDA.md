# Nurture V5.5.1 — Migration Checklist for Diogo & Mafalda

> **Golden Rule:** Keep the legacy V4.3.11 Android app and all exported backup files untouched on Diogo's Fold until final post-migration acceptance is signed off.

---

## 1. Fresh Export Procedure (Right Before Migration)

On Diogo's Samsung Galaxy Fold (V4.3.11, **without uninstalling or clearing storage**):
1. Open **Relatórios / Exportação** and export fresh copies of:
   - **Detailed historical records CSV** (`Bebé;Data;Hora;...`)
   - **Growth measurements CSV** (`Bebé;Data;Idade (dias);Peso (g);...`)
   - **Appointments CSV** (`Bebé;Data;Hora;Tipo;Título;Nota`)
   - **Comprehensive PDF report** (reference safety net)
   - *(Do **not** import the Daily Summary CSV as care events — the wizard rejects it automatically.)*
2. *(Optional, only if CTO approves V4.3.12 OTA)*: Export encrypted `.vault.csv` via **Definições → Backup Vault → Exportar protegido** and save via Android Share.
3. Save two independent copies outside GitHub (e.g., local encrypted folder on `D:\NurtureBackups` + external/cloud drive).

### Metadata Not Recoverable from CSV/PDF Alone
If migrating via CSV/PDF without an encrypted `.fcbackup`/`.vault.csv`:
- Active `sleepTimers` (in-progress sleep timer state)
- Free-text clinical plan notes & custom feeding interval / alarm / early-reminder toggles
- Standalone `observations` not included in care record notes
- Exact sub-minute timestamps on date-only growth measurements (`timeKnown: false` is preserved without inventing times)
- UI theme preference

---

## 2. Step-by-Step Migration Procedure (V5.5.1)

1. **Sign in** to the canonical Nurture V5.5.1 production app (connected exclusively to `nurture-beta` / `qzzjiwlicwqiszvlwcyu`).
2. **Confirm destination:** Verify the active family and Francisco's existing baby profile (never create a duplicate profile).
3. **Open Tools → Import Backup / Migration Wizard** (`ParityTools`):
   - Select the exported file(s) (`.vault.csv` / `.fcbackup` preferred; otherwise Detailed CSV, then Growth CSV, then Appointments CSV).
   - Verify the displayed **source file hash**.
4. **Read-Only Reconciliation Preview:**
   - Click **Preview** (zero writes).
   - Explicitly map each source baby name to Francisco's target baby profile using the dropdown.
   - Review counts: **records to add**, **duplicates excluded**, **conflicts**, **invalid rows**, and **DST/timezone warnings**.
5. **Explicit Authorization & Controlled Import:**
   - Resolve any blocking issues, check the explicit authorization box (bound to the exact source hash & destination baby), and run the idempotent import.
6. **Post-Import Verification:**
   - Compare total feeds, growth measurements, appointments, and latest weight/length against the fresh V4.3.11 PDF report.
7. **Install Unified V5.5.1 on All Devices & Verify Two-Caregiver Sync:**
   - **Web / iOS / iPadOS:** Open canonical production URL and install PWA ("Add to Home Screen").
   - **Windows:** Install `Nurture-Setup-5.5.1-rc.1.exe` (or final signed release).
   - **Android:** Install release-signed V5.5.1 APK only after signing continuity is configured (see Section 3).
   - Log a synthetic/test note or real care event on Diogo's device and confirm it appears on Mafalda's device within 1 minute (and vice versa).

---

## 3. Android Signing & Upgrade Continuity Note

- **Never** offer a debug-signed APK (`app-debug.apk`) as an in-place upgrade over a release-signed V4.3.11 install (Android rejects mismatched signing certificates).
- **Release signing requires:** the original release keystore (`storeFile`, `storePassword`, `keyAlias`, `keyPassword`) used for `v4.3.11` (`pt.francisco.babycare`) and `versionCode > 40311`.
