# Nurture V5.0.1 — Commercial Edition (release gate verified)

Branch `feature/v50-commercial-edition`, based on the live beta commit `ba04d59` (V4.9.1).
**Nothing in this branch has been deployed to the live beta.** Migration `0010` and the two Edge Functions
need CTO approval before they are applied or deployed (section 8).

## 1. What changed

| Area | Delivered in code | Verified by | Not verified yet |
|---|---|---|---|
| Account deletion | `supabase/functions/delete-account`, shared workflow `supabase/functions/_shared/accountDeletion.mjs`, SQL `nurture_admin_purge_account_data`, client `src/v44/account/deletionPolicy.js`, UI "Account and personal data" | 6 Node workflow tests, 3 PostgreSQL tests (CI) | Edge runtime against the real Auth Admin API |
| Web Push | migration `0010` (subscriptions, delivery ledger, RPCs), `supabase/functions/send-push`, `src/v44/notifications/webPush.js`, SW `push`/`notificationclick`, UI "Notifications on this device" | 7 Node tests, 3 PostgreSQL tests (CI) | Delivery to physical Android/iOS devices; the Deno `web-push` package at runtime |
| Backup & recovery | `tools/backup/nurture-backup.mjs` (encrypt, manifest, verify, isolated SQLite restore, reconciliation) | 2 Node tests + manual CLI drill on synthetic data | Restoring into PostgreSQL; PITR (not on Supabase Free) |
| Commercial UX | What's New (once per version), version card, JSON data export, skip link, focus styles, reduced motion, 2-column desktop "More" grid, 70+ previously hard-coded strings wired to PT/EN/ES | Headless Chrome smoke test (4 checks, 3 languages) | Screen-reader audit; full translation of tool cards (section 7) |
| Data-integrity fix | "Delete local data" no longer queues sync deletes | Node regression test | — |
| Intelligence foundation | `src/v44/intelligence/contracts.js` + `docs/INTELLIGENCE_ARCHITECTURE.md` | Node test | Future modules (not built, by design) |
| Release hygiene | `tests/live/*` (sanitised), `tests/browser/v50_demo_smoke.mjs`, `docs/TESTING.md` | Node test checks scripts for credentials | — |
| Distribution | `store/v50/*` listings (PT/EN/ES), privacy disclosure drafts, install guide, RC checklist, synthetic screenshots | — | Store submission (deliberately not done) |

### Data-integrity fix found during this work (fixed)
In V4.9.1, **More → Privacy → "Eliminar dados locais"** called `mutateAndEnqueue({action:'delete'})` for every
record. When signed into a family, the next sync would have **deleted the shared family records for every
caregiver**. It now only purges this device's cache (`purgeNamespaceCache`) and signs out of the family so the
cloud copy is not downloaded again. The isolated V4.9.2 hotfix (`9bc0cd1`, CI assertion fix `bd46fc5`) was
deployed to the live beta so local clear preserves pending legitimate outbox writes and quarantines any
legacy `wipe-` tombstones without syncing deletes to shared families.

## 2. Account deletion design

1. The client shows the exact scope first (`describeDeletionScope`): families that will be deleted, shared
   families the user leaves, blocking families, what is always deleted and what is never deleted.
2. The user types `DELETE MY ACCOUNT`. A current password is needed unless they signed in within 15 minutes.
3. `POST /functions/v1/delete-account` with `{confirmText, password?, idempotencyKey}`. The key is stored on the
   device and reused on every retry until the deletion succeeds.
4. Server (service role, server-side only):
   - verifies the caller with `auth.getUser(jwt)` and requires a confirmed email;
   - checks recent authentication from the JWT `amr` timestamps, or verifies the password with a throwaway client
     whose session is revoked straight away;
   - limits attempts to 3 per hour (`rate_limit_events`);
   - checks idempotency: a key belongs to one user (stored as a SHA-256 of the user id) and a completed key replays.
5. `nurture_admin_purge_account_data(user)` runs in **one transaction**:
   - It refuses (`NU409`) when the user is the sole owner of a family with other active members.
   - It deletes families where nobody else has active access.
   - In shared families it reassigns `families.created_by` and `caregiver_invitations.invited_by` to a remaining
     owner or admin. Both are `ON DELETE RESTRICT`, so without this, deleting the Auth user would always fail
     for anyone who ever created a family.
   - It revokes the user's pending invitations and removes their memberships.
   - It deletes the profile, privacy settings, notification preferences, push subscriptions, notification ledger
     and the allowlist entry.
   - Other caregivers' records stay. Their `created_by`/`updated_by` become NULL through existing FKs.
6. Global sign-out, then `auth.admin.deleteUser`. If a later step fails, the same key can be retried safely; the
   purge is idempotent. A retry *after* success (token no longer valid) still returns 200, but only when the key's
   subject hash matches and the Auth user really no longer exists.
7. The client purges every local namespace `acct:<userId>:*`, removes the push subscription and per-account local
   preferences, and signs out. The `local` and `demo` namespaces and other accounts on the device are untouched.

The audit ledger `account_deletion_requests` stores only a hashed user id, status and counts. No email.

## 3. Notification design

- **Per device:** `push_subscriptions(user_id, device_id)` are written only through
  `nurture_register_push_subscription`. If another account registers the same browser endpoint, the earlier row
  is removed, so a signed-out account stops receiving pushes on that device.
- **Generic payloads only:** `{v, kind, title:'Nurture', body, deliveryId, tag}`. `payloadIsPrivacySafe` is
  enforced in the dispatcher, and the service worker re-validates `kind` and the UUID.
- **Lifecycle:**
  - `scheduled` → `delivered`: the push service **accepted** the message (HTTP 201). This does not prove the
    device displayed it.
  - `delivered` → `acknowledged`: the user tapped it.
  - `scheduled` → `expired` or `failed`.

  The UI states this in all three languages.
- **Quiet hours** use the device's IANA time zone (`notification_preferences.timezone`). Reminders that fall in
  quiet hours are held until they expire. They are never silently moved.
- **Deduplication:**
  - Family updates: one per family per 5 minutes per device (`UNIQUE(user_id, device_id, dedupe_key)`).
  - Reminders: a deterministic key per source record.
- **Invalid subscription cleanup:** 404/410 removes the subscription immediately; 3 consecutive failures remove it.
  Ledger rows older than 30 days are pruned.
- **Reminders** are computed on the device from the user's own records, using an interval the user chose. The app
  never derives or changes a feeding plan. The independent-alarm warning is shown on the notification card.

## 4. Backup & recovery
See [BACKUP_AND_RECOVERY.md](./BACKUP_AND_RECOVERY.md).

## 5. Product intelligence
See [INTELLIGENCE_ARCHITECTURE.md](./INTELLIGENCE_ARCHITECTURE.md).

## 6. Tests
See [TESTING.md](./TESTING.md). Summary for this commit: all Node suites (15) and Python suites (4) pass locally,
the V5.0 suite has 21 tests, and the browser smoke test has 4 checks. PostgreSQL tests for `0010` run in GitHub
Actions (`v45-postgres-rls`).

## 7. Known limitations
- **Translations:** navigation, onboarding, Today, History, quick log, record descriptions, sync status and all
  V5.0 screens are translated into PT/EN/ES. Still Portuguese only:
  - some educational content and validation messages inherited from legacy modules;
  - some analytics labels.
- **Native apps:** no native build was produced for this RC (cost policy). Android/Windows/iOS packaging is
  described in `store/v50/RELEASE_CANDIDATES.md`.
- **Access tokens:** they are stateless JWTs and stay cryptographically valid until they expire (≤ 1 h) after
  deletion. They grant no data access because memberships and allowlist entries are already gone.
- **Auth email on accepted invitations:** `caregiver_invitations.invited_email` for invitations the deleted user
  **received** stays on the inviting family's record. This should be reviewed with legal counsel.

## V5.0.1 release gate

- The isolated live-beta client hotfix is commit `9bc0cd1`, deployed as
  [V4.9.2](https://07a8f3ba.nurture-beta.pages.dev). Cached records are cleared locally.
  Pending operations are kept, and legacy device-wipe tombstones are quarantined in their outbox.
  Earlier server-side deletions, if any, need separate review.
- The dispatcher accepts only an authenticated, minimal family update event
  `{ mode: "family_update", familyId, actorUserId }`. Do not configure a full-row database webhook.
  The optional producer is in `supabase/ops/install_family_push_event_trigger.sql` and needs Vault configuration after approval.
  Exact Google, Mozilla and Apple HTTPS routes are supported. Other endpoint variants require review.
  A reminder is claimed once. Ambiguous provider or transport failures can lose a notification.
- Reminders require an active membership in their source family. The dispatcher rechecks
  eligibility before each send. A provider request already in flight cannot be recalled.
- Account deletion serializes attempts, checkpoints the SQL purge and authorizes lost-response recovery
  with the original bearer and key after Auth confirms the user is missing.
- CI restores fixture data to a new PostgreSQL database and compares content and relationships.
  The fixture has an Auth schema shim. Hosted Auth recovery and physical device delivery remain separate gates.
- Authorized family migration reads back actual family-scoped rows and checks content and baby links.
  A mismatch or unavailable remote read leaves verification pending and preserves existing rows.

## 8. Deployment steps (only after CTO approval)
1. Back up the database first (`tools/backup/nurture-backup.mjs export --supabase --out <dir outside repo>`), then
   `verify` and `restore --to-sqlite` it.
2. Apply `supabase/migrations/202612100010_v50_commercial_edition.sql` (additive; V4.9.1 clients stay compatible
   because no existing table or RPC changes).
3. `supabase functions deploy delete-account` (default JWT verification on).
4. Generate VAPID keys (`npx web-push generate-vapid-keys`). Set the Edge secrets `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` and `NURTURE_DISPATCH_SECRET` (≥ 32 random chars), then
   `supabase functions deploy send-push --no-verify-jwt`.
5. Configure a trusted producer to send only `{ "mode": "family_update", "familyId": "...", "actorUserId": "..." }`
   to `send-push` with `x-nurture-dispatch-secret`. Enable Vault and pg_net, add `nurture_push_dispatch_url`
   and `nurture_push_dispatch_secret` to Vault, then apply `supabase/ops/install_family_push_event_trigger.sql`
   in the approved environment. Disable any full-row family notification webhook.
   Scheduler: `pg_cron` + `pg_net` every 5 min → `send-push` `{ "mode": "due" }`.
6. Build the client with `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_VAPID_PUBLIC_KEY`, deploy it to a
   preview branch, run `tests/live/*` with synthetic accounts, then promote.

Rollback: the client goes back to the previous Cloudflare deployment. `0010` is additive; its rollback statements
are in the migration header and only apply while no production data depends on it.
