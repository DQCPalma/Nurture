# Nurture — Product Intelligence architecture (foundation for V5.1–V6.0)

Code: `src/v44/intelligence/contracts.js` (interfaces, safety validator, registry and one descriptive reference
module). V5.0 builds **no** future module. It fixes the boundaries that every module must respect.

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
| `feeding_patterns` | intervals, daily totals, day/night split (descriptive) | feed records | suggest amounts or intervals; override the configured plan |
| `growth_trends` | WHO percentile trajectory when sex and term gestation are known | growth measurements, profile | invent missing measurements; label a child |
| `sleep_patterns` | totals, longest stretch, naps vs night | sleep records | sleep-training advice beyond AAP safe-sleep facts |
| `development_milestones` | age-appropriate CDC checklist prompts | birth date, user ticks | assess delay; diagnose |
| `family_summary` | daily/weekly caregiver handover text | all local records | leave the device without explicit sharing |
| `companion` | contextual Q&A over the local knowledge guide | knowledge base + aggregates | send records to external AI without opt-in consent and privacy review |

Interface: `{ id, analyze(input, ctx) → Insight[] }` with `input = { now, records, babies, growth }` and
`ctx = { babyAgeDays, hasClinicianPlan, externalAiConsent, locale }`. Modules are pure and deterministic, so they
can be unit-tested with synthetic data.
