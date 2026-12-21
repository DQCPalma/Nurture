# Nurture V7.0 — ASO & App Store / Google Play Package (Draft)

> Every claim below is backed by implemented features in `feature/v70-commercial-launch-readiness`. No live billing or store submission is active yet.

## App Names & Subtitles
- **PT-PT:** `Nurture — Cuidados do Bebé` · *Alimentação, sono, crescimento e família num só lugar*
- **EN:** `Nurture — Baby Care Companion` · *Feeding, sleep, growth & family sync, offline-first*
- **ES:** `Nurture — Cuidado del Bebé` · *Alimentación, sueño, crecimiento y familia sin conexión*

## Store Descriptions (Core Claims)
- **Offline-First & Private:** Log feeds, diapers, sleep, growth, appointments, and observations even in airplane mode; sync automatically when online.
- **Local-First Record Intelligence:** Track 24h & 7-day nutrition trends, WHO 2006 growth curves, sleep rhythms, and reference developmental checklists — 100% deterministic and local, with zero external AI transmission. Clinical references are pending pediatrician review; Nurture does not diagnose or detect emergencies.
- **Multi-Caregiver Family Sync (Prepared — Not Yet Enabled in Production):** Share timelines, handover notes, and care tasks across parents and caregivers with strict role-based isolation (shared coordination requires migration `0010` and Edge Functions, which remain undeployed in production).
- **Encrypted Backups:** Export and verify AES-256-GCM password-protected backups anytime.

## Keywords
- **PT-PT:** bebé, amamentação, biberão, sono bebé, fraldas, crescimento OMS, pediatria, rotina bebé, cuidadores
- **EN:** baby tracker, feeding log, sleep tracker, diaper log, WHO growth chart, newborn care, family sync, offline baby app
- **ES:** seguimiento bebé, lactancia, biberón, sueño bebé, pañales, crecimiento OMS, rutina bebé, cuidadores

## Privacy Nutrition Labels / Google Play Data Safety
- **Data Collected (optional cloud sync):** Account email, user-entered baby care logs.
- **Data Shared with Third Parties:** None.
- **Data Encrypted in Transit:** Yes (HTTPS/TLS).
- **Data Deletion:** Revocation supported; full account deletion is prepared in migration `0010` (not yet deployed in production).
- **Required Reviews Before Store Publication:** Independent legal (GDPR), regulatory (MDR non-medical-device boundary), and pediatrician clinical review are required before public store release. No native iOS IPA exists yet (iOS is PWA interim only).
- **Age Rating:** 4+ (Apple) / Everyone (Google Play).
- **Reviewer Notes:** Demo/synthetic mode available without sign-in; commercial tiers (Free/Premium/Family) are currently mocked with no live billing.
