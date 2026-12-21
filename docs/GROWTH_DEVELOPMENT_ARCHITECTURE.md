# Nurture V5.2 — Growth & Development Intelligence Architecture

Release candidate: `5.2.0-rc.1` (branch `feature/v52-growth-development-intelligence`, based on verified V5.1.0-rc.1 commit `a17a130`).

> **Corrected in V5.3:** WHO values are approximate (interpolated), "wake windows" are only gaps between recorded sleep, and milestone items were re-checked against CDC. See `FAMILY_INTELLIGENCE_ARCHITECTURE.md`, section 5.

## 1. Module Architecture

All V5.2 modules live under `src/v44/intelligence/`, strictly decoupled from the V4.3.x private server (`server.py`, `www/`), running 100% locally and offline with **zero** external AI APIs, **zero** new production database migrations, and **zero** Edge Function deployments.

| Layer | Module | Responsibility |
|---|---|---|
| P0 Nutrition accuracy | `src/v44/intelligence/nutritionEngine.js` | Never uses future weight for historical ml/kg; excludes pre-birth days from missing stats; observational day statuses; strict `babyId` isolation; distinguishes observed zero, missing data, and unmeasured intake |
| P1 Growth Intelligence | `src/v44/intelligence/growthEngine.js` | Reuses verified WHO 2006 LMS tables (`www/intelligence.js` + `www/extended.js`, 0–60 months, 24m recumbent/standing switch) with zero duplication and zero extrapolation; computes percentiles, z-scores, preterm corrected age, velocity (`g/day`, `g/week`, `cm/month`), weight change since birth, and invalid/duplicate/inconsistent flags |
| P2 Sleep Intelligence | `src/v44/intelligence/sleepEngine.js` | Rolling 24h & calendar-day sleep, day/night split, episode counts, longest stretch, gaps between recorded sleep (not confirmed awake time), 3/7/14/30d trends, overlap merging, ongoing timer support |
| P3 Diaper & Care | `src/v44/intelligence/diaperEngine.js` | Wet/dirty/mixed counts from standalone and feed-attached diapers, rolling 24h & calendar summaries, 3/7/14/30d trends, descriptive feed pairing |
| P4 Development Milestones | `src/v44/intelligence/milestonesRegistry.js` | CDC 2022 + WHO 2006 motor milestones across Motor, Communication, Social, Cognitive categories; preterm corrected age; caregiver observations persisted in existing `observations` collection (no DB migration) |
| P5 Integrated Intelligence | `src/v44/intelligence/integratedIntelligence.js` | Unifies all 5 domains for one strictly isolated baby; validates every insight via `IntelligenceContracts.validateInsight`; generates 7-day unified daily & weekly summaries |
| P6 Premium UX | `app-v45/src/components/GrowthDevelopmentHub.tsx` | Responsive 5-tab Intelligence Hub (Nutrition, Overview, Growth WHO SVG charts, Sleep & Care, Development Milestones) in Nurture Light & Orbit Dark, PT-PT/EN/ES |

## 2. Implemented vs. Simulated & Limitations

- **Implemented (real local deterministic code):** All P0–P6 engines, WHO 2006 LMS calculations (validated against official WHO test vectors), interactive WHO SVG charts, sleep overlap merging, diaper analytics, CDC/WHO milestone explorer + observation logging, integrated daily/weekly summaries, PT-PT/EN/ES translations, offline PWA shell, and synthetic preview DB isolation.
- **Simulated (preview demo only):** Synthetic multi-baby dataset (`Inês Demo`, term mixed-fed; `Tomás Demo`, preterm `35+2`) running in-memory with `VITE_SYNTHETIC_PREVIEW=1` and `syntheticOnly: true` cloud isolation.
- **Clinical, engineering & deployment limitations:**
  - Preterm infants prior to 40 weeks postmenstrual age (`correctedAgeDays < 0`) are not evaluated on WHO 2006 term curves (specialized neonatal charts such as Fenton/INTERGROWTH-21st are out of scope for V5.2).
  - WHO 2006 tables cover 0–60 months only; ages > 60 months or unspecified sex (`X`) return no percentile/z-score.
  - Milestone observations are stored in existing `observations` records using `[milestone:<id>]` note prefix + `extraPayload.milestoneId` so no production migration is needed; dedicated relational milestone tables remain a future option.
  - V5.0 migration `0010` and Edge Functions remain undeployed pending separate CTO release approval.
