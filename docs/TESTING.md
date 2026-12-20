# Nurture — Reproducible tests (V5.0)

All tests use synthetic data only.

## 1. Offline unit & integration (CI: `test` job)
```bash
for t in test_*.cjs; do node "$t"; done           # Node ≥ 22.13 (node:sqlite used by the backup test)
python test_v2.py && python test_v41.py && python test_v42.py && python test_v43.py   # legacy V4.3 server
```
`test_v50_commercial.cjs` (21 tests) covers:
- account deletion workflow: auth, re-authentication, rate limit, sole-owner block, partial failure and retry,
  idempotency, key conflict;
- client deletion scope and local purge;
- the "delete local data" integrity fix;
- Web Push planning, quiet hours across time zones, privacy-safe payloads, lifecycle, response classification
  and capability detection;
- encrypted backup, tamper detection and isolated SQLite restore with reconciliation;
- intelligence guards;
- version metadata, and a credential scan of `tests/live/*`.

## 2. PostgreSQL RLS / RPC (CI: `v45-postgres-rls` job, postgres:16)
The job applies every migration in order, then runs `supabase/tests/rls_and_sync_test.sql` and
`supabase/tests/v50_account_push_test.sql`. The V5.0 SQL tests cover:
- anon and authenticated callers are denied the service-role RPCs and the deletion ledger;
- per-device push registration, endpoint hand-over and self-only reads;
- reminder scheduling limits;
- invalid subscription cleanup, expiry and acknowledgement ownership;
- the sole-owner block being atomic;
- shared-family purge preserving other caregivers' records, then deleting `auth.users` without FK errors;
- solo-family purge.

## 3. Front-end build + browser smoke (local)
```bash
(cd app-v45 && npm ci && npm run build)
node tests/browser/v50_demo_smoke.mjs --screenshots store/v50/screenshots   # CHROME_PATH=... if not default
```
Checks:
1. What's New appears once per version.
2. Skip link, main landmark and `lang` attribute are present.
3. In PT/EN/ES: Today, More, the notification and version cards, the alarm warning, and no account card in demo.
4. No console errors.

The run also regenerates the synthetic store screenshots.

## 4. Live acceptance against a Supabase project (manual, after approval only)
`tests/live/verify_live_0007.mjs`, `tests/live/verify_live_v491.mjs` and `tests/live/browser_accept_v491.mjs`
create **disposable synthetic users** (`*@nurture-test.invalid`), test them and delete them. They never touch
existing families.
```bash
export NURTURE_LIVE_ACCEPTANCE=synthetic-only     # required; scripts refuse to run without it
export SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=...   # from a secure store, never committed
node tests/live/verify_live_v491.mjs
```
The scripts use `npx supabase db query --remote` for allowlist setup, so the Supabase CLI must be linked to the
target project. No credentials, project refs or personal emails are stored in the repo; `test_v50_commercial.cjs`
enforces this.

V5.0 live tests for account deletion and push are **not** written yet. They depend on deploying migration `0010`
and the Edge Functions, which needs CTO approval.
