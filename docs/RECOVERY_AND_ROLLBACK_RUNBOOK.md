# Nurture V5.4.0-rc.1 — Recovery and Rollback Runbook

## 1. What can be rolled back

| Item | Rollback | Limits |
|---|---|---|
| Client | Promote the previous Cloudflare deployment (V4.9.2, `07a8f3ba`) | Devices update on their next full reload. Records created in V5.4 stay; V4.9.2 shows tasks and notes with their `[nurture:…]` prefix |
| Database | Nothing to roll back: V5.4 applies no migration | — |
| Device data | Not needed: same database name and sync state format | A device that went back to V4.9.2 keeps its outbox. A record saved with posture keeps it unless V4.9.2 edits it |

Rolling back never deletes records. It cannot undo edits already synced; those are part of the family's data.

## 2. When to roll back

Roll back the client immediately if any of these happens:
- records disappear or show for the wrong baby or family;
- a device stops syncing (outbox keeps growing) with no network cause;
- a caregiver loses access they should have, or keeps access after removal;
- the app does not start on a supported browser.

Then follow section 3. Do not "fix forward" on the live family beta.

## 3. Client rollback steps

1. Cloudflare Pages → `nurture-beta` → Deployments → the V4.9.2 deployment → **Rollback to this deployment**.
2. Ask caregivers to reload the app twice (or close all its windows).
3. Check that a synthetic account syncs on V4.9.2.
4. Keep the V5.4 deployment for investigation. Do not delete data on the server.

## 4. Recovery

| Scenario | Procedure | Tested? |
|---|---|---|
| Lost device / cleared browser | Sign in again; the family's data is pulled from the server | Yes, sync tests |
| Unsent changes on a device | Kept in the outbox across reloads, upgrades and rollbacks; sent when online. Lost only if browser storage is cleared before sending | Yes, outbox tests |
| Bad edit by a caregiver | Records are versioned but there is no undo history on the server; re-enter the correct value | — |
| Database corruption or loss | Encrypted export → `verify` → `restore --to-sqlite` gives a checked copy. CI restores a PostgreSQL dump into a fresh database and compares a fingerprint | Partly, see below |

What is **not** tested, so no recovery is promised for it:
- Loading an `.nbk` export back into PostgreSQL or Supabase.
- Restoring the hosted Supabase project, including Auth users and passwords.
- Point-in-time recovery, which Supabase Free does not provide. The recovery point is the last manual export.

A backup has value only after its `verify` and `restore` drill passed. Neither proves the hosted restore will work.

## 5. Deployment approval checklist (CTO)

- [ ] CI green on the release commit: `test`, `v45-postgres-rls`, `edge-runtime-smoke`, `v45-shell-build`, `browser-smoke`, `real-schema-sync`
- [ ] Synthetic preview reviewed (`preview-v54-synthetic`): light/dark, mobile/tablet/desktop, PT/EN/ES
- [ ] Manual device tests in section 6 passed and recorded
- [ ] Fresh cloud backup verified and restore-drilled; report filed
- [ ] Rollback target deployment id recorded
- [ ] Caregivers told about the upgrade, and that V4.9.2 shows tasks with a `[nurture:…]` prefix
- [ ] Confirmed: no migration and no Edge Function in this release
- [ ] Approval to deploy V5.4.0-rc.1 to the live family beta: ______ (name, date)

### Separate approval: migration 0010 and Edge Functions (not part of V5.4)
Follow `docs/V50_COMMERCIAL_EDITION.md`, section 8:
1. Back up the database; verify and restore-drill it.
2. Apply `202612100010_v50_commercial_edition.sql`. It is additive; `real-schema-sync` runs the V5.4 suite with it applied.
3. Deploy `delete-account` (with JWT verification), then `send-push` (no JWT verification; protected by the dispatch secret).
4. Set the VAPID keys and the dispatch secret as Edge secrets only.
5. Set up the producer and scheduler through Vault.
6. Rebuild the client with `VITE_VAPID_PUBLIC_KEY`.
7. Test on real devices before enabling push for families.

Rollback for 0010 is in the migration header and only applies while no data depends on it.

## 6. Manual device tests still required

Automated tests cannot cover these:
- [ ] iPhone Safari, installed to the Home Screen: install, offline start, update from V4.9.2, sync
- [ ] Android Chrome, installed PWA: same
- [ ] Windows desktop browser: same
- [ ] Two real devices on the hosted Supabase project with synthetic accounts: invitation, handover read confirmation, task completion, revocation
- [ ] A V4.9.2 device left offline with pending changes, upgraded, then brought online
- [ ] Printing the appointment summary on a real printer or "Save as PDF" on each platform
- [ ] Screen reader pass (VoiceOver, TalkBack) on Today, quick log and the Family hub
