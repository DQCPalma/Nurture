# Nurture V4.5 — Low-Cost Cloud Setup (Supabase Free + Cloudflare Pages)

Nurture V4.5 runs **100% locally without an account** when no cloud variables are configured. To enable Zero Setup Cloud with near-zero cost:

## 1. Supabase Free Tier (Auth + PostgreSQL + RLS)

1. Create a free Supabase project at https://supabase.com.
2. Apply migrations in order via Supabase SQL Editor or CLI:
   - `supabase/migrations/202612090001_v44_foundation_schema.sql`
   - `supabase/migrations/202612090002_v44_rls_policies.sql`
   - `supabase/migrations/202612090003_v44_incremental_sync.sql`
   - `supabase/migrations/202612100001_v45_sync_security_hardening.sql`
   - `supabase/migrations/202612100002_v451_enforce_rpc_only_writes.sql`
3. In **Authentication → URL Configuration**, add your Cloudflare Pages URL as Site URL and Redirect URL.
4. Keep **Confirm email** enabled (required by `nurture_accept_invitation`).
5. Copy **Project URL** and **anon (publishable) key** only. **Never expose `service_role` to the client.**

## 2. Cloudflare Pages (Static Frontend Hosting — Free Tier)

1. Connect `DQCPalma/Nurture` in Cloudflare Pages.
2. Build settings:
   - **Root directory:** `app-v45`
   - **Build command:** `npm ci && npm run build`
   - **Build output directory:** `dist`
3. Environment variables (Production & Preview):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`

## 3. Private V4.3.x Compatibility

The active private family server (`server.py`, `www/`) and local storage keys (`francisco-care-v1`, `FCVault` backups) remain completely untouched and continue operating independently.
