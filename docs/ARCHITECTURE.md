# Architecture

- Frontend: HTML/CSS/JavaScript PWA, local-first persistence, shared versioned state.
- Server: Python 3.11+ and SQLite, private single-instance deployment, family auth/invites, revision-based synchronization. Use HTTPS through a private reverse proxy (e.g. Tailscale Serve), not public exposure.
- Native: Electron on Windows, Capacitor Android/iOS; source wrappers, not certified installers.
- Notifications: local scheduling and server push queue; actual cross-device delivery and locked-screen alarms unverified.
- Backup: AES-256-GCM encrypted exports, separate database recovery utility. Active local storage and SQLite are not application-encrypted.
- Knowledge: local searchable guidance and LMS growth reference estimates. No external LLM integration by default.
- Legacy identifiers: retain `francisco-care-v1`, `francisco.family.v2`, backup identifiers, `FRANCISCO_*` settings, `X-Francisco-Native` and native application IDs to avoid stranding existing users. A future migration requires explicit testing.

## V4.4 Commercial Cloud Foundation (Coexistence Architecture)

- **Target stack:** React + TypeScript + Vite (gradual strangler-fig migration from `www/`), Supabase Auth (Zero-Setup magic link / invite codes), PostgreSQL with strict Row Level Security, incremental sync (revisions + tombstones + idempotency keys), IndexedDB local-first storage, and Cloudflare Pages static hosting.
- **Coexistence:** `supabase/migrations/` and `src/v44/` coexist alongside the active V4.3.x `server.py` + `www/` deployment without modifying private server state, legacy storage keys, or encrypted `FCVault` backups.
- **Security requirements:**
  - `ENABLE` and `FORCE ROW LEVEL SECURITY` on all cloud tables (`profiles`, `families`, `family_memberships`, `caregiver_invitations`, `babies`, `care_records`, `growth_measurements`, `appointments`, `observations`, `sync_metadata`).
  - Anti-privilege-escalation trigger + RLS policies prevent self-promotion (`caregiver`/`viewer` -> `admin`/`owner`) and cross-family `baby_id` references.
  - Invitation tokens are stored as SHA-256 hashes only; `viewer` role is strictly read-only.
- **Migration strategy:** `src/v44/migration/legacyMigration.js` performs read-only previews of plain JSON and encrypted `FCVault` backups, preserving all IDs, raw timestamps, and payload fields, never silently merging babies by name or dropping shared-timestamp records, flagging missing/ambiguous timezones and invalid/duplicate IDs, and blocking upload without explicit authorization.
- **Current limitations (V4.4):** No cloud project or paid infrastructure provisioned yet; auth and sync transport in the browser demo are simulated locally; SQL RLS tests (`supabase/tests/rls_and_sync_test.sql`) require a local PostgreSQL/Supabase instance to execute.
- **Next phase (V4.5 Zero Setup Cloud):** Provision free-tier Supabase + Cloudflare Pages, wire real Supabase Auth and incremental sync RPCs into the `src/v44/` boundaries, and execute live RLS + multi-device E2E verification.
