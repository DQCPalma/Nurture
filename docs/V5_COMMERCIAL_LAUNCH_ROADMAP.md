# Nurture V5.0 — Commercial Launch Readiness & Rollback Guide

> **Status update (5.0.0-rc.1, branch `feature/v50-commercial-edition`):** items 1, 2 and 5 now have code, tests and
> documentation, but none of them is deployed. See [V50_COMMERCIAL_EDITION.md](./V50_COMMERCIAL_EDITION.md),
> [BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md) and `store/v50/`. Items 3, 4 and 6 remain external launch gates.

This document lists the remaining non-code and engineering gates required before public commercial launch (V5.0), plus the rollback procedure for the live `nurture-beta` deployment.

## 1. Remaining Commercial Launch Requirements

1. **Complete account deletion (`auth.users`)**
   - Current V4.9.1 client safely removes family memberships, deletes owned families (with confirmation), and purges local caches, but Supabase client JWTs cannot delete the `auth.users` identity row itself.
   - V5.0 requires a verified, rate-limited Supabase Edge Function using the service-role key (server-side only) that validates the caller JWT, verifies zero orphaned owned families, deletes `auth.users`, and emits an anonymized audit event.

2. **Physical device notification testing**
   - Local notification preferences, quiet hours, and deduplication are implemented and unit-tested.
   - Real background/locked-screen push delivery has NOT yet been verified on physical iOS (Safari PWA / APNs) and Android (FCM) devices for V4.9.1.
   - Retain the independent feeding alarm warning permanently.

3. **GDPR & legal review**
   - [PRIVACY_AND_TERMS_DRAFT.md](./PRIVACY_AND_TERMS_DRAFT.md) is a draft only; do not claim GDPR compliance or medical-device certification.
   - Requires qualified legal counsel review for EU/PT/ES privacy policy, terms of service, data processing agreements (Supabase EU + Cloudflare), age-of-consent disclosures, and clinical non-diagnostic disclaimers.

4. **App store & desktop distribution**
   - Complete [DISTRIBUTION_CHECKLIST.md](./DISTRIBUTION_CHECKLIST.md): Google Play production signing & Play Console disclosures, Apple Developer Program enrollment & iOS App Review (health/baby-care metadata), Windows code-signing certificate for Electron auto-updates.

5. **Production backup & recovery**
   - Supabase Free does not include automated Point-in-Time Recovery (PITR).
   - Before commercial launch, upgrade to scheduled automated backups with tested restore drills into an isolated PostgreSQL instance and defined RPO/RTO targets.

6. **Brand & trademark validation**
   - Perform EUIPO/INPI/USPTO trademark clearance for the "Nurture" name, logo mark, and domain before paid marketing or store publishing.

## 2. Live Beta Rollback Path (`nurture-beta.pages.dev`)

- **Previous stable V4.8.1 build:** branch `feature/v48-live-cloud-beta`, commit `14d7163`.
- **Database compatibility:** Migrations `202612100007`, `202612100008`, and `202612100009` are strictly additive and verified compatible with the V4.8.1 client. No destructive DB rollback is needed to revert the frontend.
- **Instant client rollback:**
  1. In Cloudflare Dashboard -> Pages -> `nurture-beta` -> Deployments -> select the previous `14d7163` deployment -> **Rollback to this deployment**; OR
  2. Via CLI: checkout `14d7163`, build `app-v45`, and run `npx wrangler pages deploy app-v45/dist --project-name=nurture-beta --branch=production`.
- **PWA cache invalidation:** Service worker cache prefix `nurture-universal-shell-` cleans up older caches on `activate` (`v4.8.1` -> `v4.9.1`).
