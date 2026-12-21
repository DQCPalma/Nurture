# Nurture — Product Intelligence architecture (foundation for V5.1–V6.0)

Code: `src/v44/intelligence/contracts.js` (interfaces, safety validator, registry and reference module) plus
the V5.1 Nutrition & Feeding Intelligence modules (`nutritionEngine.js`, `nutritionKnowledge.js`,
`nutritionInsights.js` — see [NUTRITION_ARCHITECTURE.md](./NUTRITION_ARCHITECTURE.md)).

## Rules enforced in code (`validateInsight`)
| Rule | Enforcement |
|---|---|
| Evidence-based | `evidence[]` must cite a registered source (`SOURCES`: WHO 2006, AAP safe sleep 2022, CDC milestones 2022, DGS PNSIJ, or `user_records` for purely descriptive facts) |
| Explainable | `title` + plain-language `explanation` required, plus `basedOn` (record ids / window) |
| Age-aware | `ageRangeDays` required; suppressed outside the baby's age |
| Non-diagnostic | PT/EN/ES patterns reject diagnoses ("is underweight", "diagnóstico", …), prescriptive feeding or medication changes ("increase feeds to", "aumenta as tomas", "reduce la leche") and "ignore your doctor" phrasing |
| Clinician plan first | `reminder_suggestion` insights must declare `respectsClinicianPlan` when the baby has a clinician plan |
| Local-first, no external AI | `registerModule` rejects `usesExternalAI`; any insight with `requiresExternalAI` needs explicit consent (`allow_ai_consent`, default false). V5.0 ships no external AI |

Anything a module cannot state safely becomes a `discuss_with_clinician` insight ("talk to your clinician about
…"). It never becomes advice. Suppressed insights are returned with their reasons for transparency and testing.

## Module boundaries (future)
| Module id | Scope (V5.1+) | Inputs | Must never |
|---|---|---|---|
| `feeding_patterns` | **Implemented (V5.1)**: rolling 24h vs calendar day, ml/kg, 3/7/14/30d trends, day/night split, weight pairing, explainable local insights | feed & growth records | suggest amounts or intervals; estimate breastfeeding ml; override the configured plan |
| `growth_trends` | **Implemented (V5.2)**: WHO 2006 LMS percentiles/z-scores (reused), velocity, weight since birth, corrected age | growth measurements, profile | invent missing measurements; extrapolate >60m; label a child |
| `sleep_patterns` | **Implemented (V5.2)**: rolling 24h/calendar totals, day/night split, longest stretch, wake windows, overlap merging | sleep records + active timer | sleep-training advice; advise skipping feeds |
| `development_milestones` | **Implemented (V5.2)**: CDC 2022 + WHO 2006 age-appropriate educational explorer + compatible caregiver observations | birth date, gestation, observations | assess delay; diagnose |
| `family_summary` | **Implemented (V5.2)**: unified daily/weekly cross-domain summary & descriptive diaper/care insights | all local records (isolated per baby) | infer causation; leave device without explicit sharing |
| `companion` | contextual Q&A over the local knowledge guide | knowledge base + aggregates | send records to external AI without opt-in consent and privacy review |

Interface: `{ id, analyze(input, ctx) → Insight[] }` with `input = { now, records, babies, growth }` and
`ctx = { babyAgeDays, hasClinicianPlan, externalAiConsent, locale }`. Modules are pure and deterministic, so they
can be unit-tested with synthetic data.
