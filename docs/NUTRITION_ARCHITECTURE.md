# Nurture V5.1 — Nutrition & Feeding Intelligence Architecture

Release candidate: `5.1.0-rc.1` (branch `feature/v51-nutrition-intelligence`, based on verified V5.0.1 commit `cd4a1fc`).

## 1. Architecture Overview

All V5.1 Nutrition Intelligence modules live under `src/v44/intelligence/`, keeping the V4.3.x private server (`server.py`, `www/`) completely decoupled and requiring **zero** new database migrations, **zero** Edge Functions, and **zero** external AI APIs.

| Layer | File | Responsibility |
|---|---|---|
| Analytics engine (P1) | `src/v44/intelligence/nutritionEngine.js` | Deterministic local-first calculations: rolling 24 h vs. calendar-day intake, ml/kg, intervals, 3/7/14/30d trends, day/night split, weight correlation, DST/timezone accuracy, preterm corrected age, data quality flags |
| Clinical knowledge registry (P2) | `src/v44/intelligence/nutritionKnowledge.js` | Versioned (`2026.12-v5.1`) educational references (WHO, NHS, AAP, ESPGHAN, DGS) with source, publication date, population, applicability, and limitations |
| Local insights generator (P3) | `src/v44/intelligence/nutritionInsights.js` | Deterministic PT-PT / EN / ES-ES natural-language insights validated against `IntelligenceContracts.validateInsight` |
| Safety contracts | `src/v44/intelligence/contracts.js` | Enforces evidence citations, age gating, non-diagnostic/non-prescriptive language, and local-first execution |
| UI dashboard (P4) | `app-v45/src/components/NutritionDashboard.tsx` | Responsive mobile/tablet/desktop dashboard integrated into the Analytics tab (Nurture Light & Orbit Dark, PT/EN/ES) |

## 2. Core Clinical & Data-Integrity Invariants

1. **No breastfeeding volume estimation:** Direct breastfeeding (`method: 'breast'`) or unmeasured `mixed` feeds without an explicit `ml` value are counted in `feedCount`, `breastfeedCount`, `breastfeedMinutes`, and `unmeasuredFeedCount` — **never** estimated into `totalMl`, `avgVolumeMl`, or `mlPerKg`.
2. **Rolling 24 h vs. calendar day:** Rolling 24 h always spans `[now - 24h, now]`. Calendar day uses `Intl.DateTimeFormat` in the baby's/device's IANA time zone and computes exact local midnight-to-midnight duration (23 h on spring-forward, 25 h on fall-back DST transitions), flagging partial days so incomplete today totals never skew multi-day averages.
3. **Corrected age:** For preterm infants (`gestation < 37 weeks` and chronological age `< 24 months`), corrected age is computed against 40 weeks full term and gates preterm-specific educational references (ESPGHAN).
4. **Separation of data layers:** Observed measurements (`observed_measurement`), statistical trends (`statistical_trend`), data quality notices (`data_quality`), and educational references (`clinical_reference`) are strictly separated in data structures and UI presentation.
5. **Synthetic preview isolation:** Builds with `VITE_SYNTHETIC_PREVIEW=1` strip Supabase/VAPID env vars at compile time (`vite.config.ts`), lock the app into synthetic demo mode, and pass `syntheticOnly: true` to `supabaseAdapter.js`, structurally preventing any connection to the production database.

## 3. Implemented in V5.1 vs. Future Capabilities

| Status | Capability |
|---|---|
| **Implemented (V5.1.0-rc.1)** | Rolling 24 h vs. calendar-day intake; formula, expressed, breastfeeding & mixed tracking without ml estimation; ml/kg using latest valid weight; 3/7/14/30d trends; day/night distribution; descriptive historical weight × intake pairing; missing/incomplete day & stale-weight detection; preterm corrected age; DST/timezone accuracy; versioned WHO/NHS/AAP/ESPGHAN/DGS registry; local explainable PT/EN/ES insights; interactive responsive Nutrition Dashboard; offline operation; synthetic preview DB isolation |
| **Future (not implemented in V5.1)** | Sleep-pattern intelligence module (`sleep_patterns`); developmental milestone intelligence (`development_milestones`); caregiver handover narrative (`family_summary`); optional opt-in AI companion (requires explicit consent, privacy review, and separate CTO approval); solid-food nutrient breakdown; clinician-exportable nutrition PDF appendix |
