# Nurture V4.8 — Private Beta Deployment Checklist (Zero Cost)

Use only **free tiers** (Supabase Free + Cloudflare Pages Free). Never expose `service_role` keys or import real family data during beta setup.

## 1. Supabase Free (EU Region)

1. Create a free project at https://supabase.com selecting an EU region (**eu-west-1 Ireland** or **eu-central-1 Frankfurt**).
2. In **SQL Editor**, run these 6 migrations in exact order:
   1. `supabase/migrations/202612090001_v44_foundation_schema.sql`
   2. `supabase/migrations/202612090002_v44_rls_policies.sql`
   3. `supabase/migrations/202612090003_v44_incremental_sync.sql`
   4. `supabase/migrations/202612100001_v45_sync_security_hardening.sql`
   5. `supabase/migrations/202612100002_v451_enforce_rpc_only_writes.sql`
   6. `supabase/migrations/202612100003_v48_private_beta_gate.sql`
   7. `supabase/migrations/202612100004_v481_fail_closed_beta_security.sql`
   8. `supabase/migrations/202612100005_v481_authenticated_select_grants.sql`
3. **Mandatory (fail-closed):** insert authorized, email-verified tester emails into `public.beta_allowlist` (all cloud access is denied while empty):
   ```sql
   INSERT INTO public.beta_allowlist (email, notes) VALUES
     ('tester1@example.com', 'Beta tester 1'),
     ('tester2@example.com', 'Beta tester 2');
   ```
4. In **Authentication → URL Configuration**:
   - **Site URL:** `https://<your-pages-project>.pages.dev`
   - **Redirect URLs:** `https://<your-pages-project>.pages.dev/**`
   - Keep **Confirm email** enabled.
5. Copy **Project URL** and **anon (publishable) key** only.

## 2. Cloudflare Pages Free (Permanent HTTPS Beta URL)

1. Connect `DQCPalma/Nurture` in Cloudflare Pages (branch `feature/v48-live-cloud-beta` for beta preview, or `main` after CTO merge).
2. Build settings:
   - **Root directory:** `app-v45`
   - **Build command:** `npm ci && npm run build`
   - **Build output directory:** `dist`
3. Environment variables:
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase public `anon` key
4. Deploy. Synthetic demo is immediately reachable at `https://<your-pages-project>.pages.dev/?demo=1`.

## 3. Live Cloud End-to-End Verification (Synthetic Accounts)

Create 3 synthetic test users in Supabase Auth (confirmed emails), add Users A & B to `beta_allowlist`, and run:

```bash
SUPABASE_URL=https://YOUR-REF.supabase.co \
SUPABASE_ANON_KEY=YOUR-ANON-KEY \
TEST_A_EMAIL=synth-a@example.test TEST_A_PASS=... \
TEST_B_EMAIL=synth-b@example.test TEST_B_PASS=... \
TEST_C_EMAIL=synth-c@example.test TEST_C_PASS=... \
node scripts/verify-live-cloud-e2e.mjs
```
