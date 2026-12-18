# Nurture V5.4.2-rc.1 — Private Beta Upgrade Runbook

Moves the live family beta from client V4.9.2 to V5.4.2-rc.1. **Do not start without the approval checklist in
`RECOVERY_AND_ROLLBACK_RUNBOOK.md`, section 5.**

## 1. What changes

| Layer | Change |
|---|---|
| Client (Cloudflare Pages) | V4.9.2 → V5.4.2-rc.1. One static deployment |
| Database | **None.** The client works with migrations 0001–0009, which are already live. 0010 stays undeployed |
| Edge Functions | **None** |
| Accounts, families, invitations | Unchanged. Nobody recreates anything |
| Device data | Same IndexedDB database (`nurture-universal-local`) and the same sync state format. The V4.9.2 outbox is read as is |

### V5.0 server features without migration 0010
These features stay inert and fail safely:
- Push notifications stay off, because the build has no `VITE_VAPID_PUBLIC_KEY`.
- Full account deletion says it is not active on this server.
- Privacy-preference saves are skipped silently.

"Remove my cloud access" (0004) keeps working.

## 2. Compatibility

- **Old and new clients together:**
  - V4.9.2 clients keep reading and editing every record.
  - They see V5.3+ tasks, handover notes and read confirmations as observations with a `[nurture:…]` prefix. Editing them there keeps the prefix, so nothing is lost.
  - Length posture set in V5.4 is reset to "not recorded" if a V4.9.2 client edits that measurement.
- **New client on old data:** all V4.9.2 records stay readable and editable. Verified by `v54_real_sync.mjs` (upgrade test, which uses the V4.9.2 sync code from `bd46fc5`).
- **Offline devices:** pending changes made in V4.9.2 are kept and sent after the upgrade.

## 3. Facts verified on 2026-12-12

| Item | Value |
|---|---|
| Live production deployment (rollback target) | `07a8f3ba-650c-4f83-b3a7-47a8d352e06b`, https://07a8f3ba.nurture-beta.pages.dev, commit `9bc0cd1`, V4.9.2, cache `v4.9.2` |
| Cloudflare production branch | `feature/v48-live-cloud-beta`. **Any push to that branch deploys to production.** Never push there as part of this upgrade |
| Synthetic preview | https://preview-v54-synthetic.nurture-beta.pages.dev, byte-identical to a fresh synthetic build of the release commit |
| Hosted staging preview | https://preview-v54-staging.nurture-beta.pages.dev (immutable `85d2c2d6`), connected exclusively to `nurture-staging` (`pbdzcvbwpjlydufwogik`), `VITE_SHARED_COORDINATION=1` enabled for staging device acceptance only |
| Production configuration | A local production build of 5.4.2-rc.1 with the live project URL and anon key passes `tools/release/preflight.mjs production` (one Supabase origin, anon role only, shared coordination disabled) |
| Remote GitHub CI status | Blocked by external GitHub account billing lock (`account is locked due to a billing issue`). Do not rerun blocked workflows until billing is resolved; rely on local regression suites for staging prep only |
| Shared coordination | Off for signed-in families (release gate, see section 2). Turn on only with `VITE_SHARED_COORDINATION=1` after every caregiver device runs ≥ 5.4 |

## 4. Before the upgrade (T−1 day)

1. Take a cloud backup and verify it (section 7). Keep the report.
2. Ask every caregiver to open the app online once, so pending changes are sent.
3. Confirm CI on the release commit is green.
4. Complete the device checklist (section 8) on the synthetic preview.
5. Re-check the rollback target: `npx wrangler pages deployment list --project-name nurture-beta --environment production`.

## 5. Build and deploy (after approval)

Run on a trusted machine. Set the variables **for the build itself**. In earlier drafts they were set only for `npm ci`, which would have produced a local-only build. `NURTURE_RELEASE=production` now makes the build fail if they are missing.

```bash
cd app-v45
npm ci
export NURTURE_RELEASE=production
export VITE_SUPABASE_URL=https://<project-ref>.supabase.co   # Supabase → Project Settings → API
export VITE_SUPABASE_ANON_KEY=<anon public key>               # never the service-role key
unset VITE_SYNTHETIC_PREVIEW VITE_SHARED_COORDINATION
npm run build
node ../tools/release/preflight.mjs production "$VITE_SUPABASE_URL"   # must print PREFLIGHT OK
npx wrangler pages deploy dist --project-name nurture-beta --branch preview-v54-live-check
```
1. Open the `preview-v54-live-check` URL and sign in with a synthetic beta account only (section 6). Never use a family account for checks.
2. Promote that exact deployment in Cloudflare (Deployments → … → Promote to production). Do not rebuild.
3. Keep `07a8f3ba` for rollback.

The synthetic preview build uses `VITE_SYNTHETIC_PREVIEW=1` and must pass `preflight.mjs synthetic`, which proves it has no Supabase URL or key.

## 6. Verification after deployment

- [ ] The app shows version 5.4.2-rc.1 (More → About) after one reload. The service worker replaced the `v4.9.2` cache.
- [ ] The synthetic account sees its family, babies and records; the Family hub shows "Synced" within a minute.
- [ ] A record saved on device A appears on device B; a handover note can be marked as read on B.
- [ ] Airplane mode: a record is saved, the hub shows "Offline"; it is sent when back online.
- [ ] A V4.9.2 device that has not upgraded yet still syncs (keep one old browser profile for this).
- [ ] No errors in the Supabase logs for `nurture_push_sync_op` / `nurture_pull_sync_events` beyond normal 401s.

## 7. Production backup and integrity verification (Windows PowerShell, outside GitHub)

**Do not execute against production until separately authorized.** Write files only to a folder outside the repository (e.g. `D:\NurtureBackups`); the tool refuses paths inside the repo.

```powershell
Set-Location 'D:\AI Projects\Nurture'
$env:NURTURE_BACKUP_PASSPHRASE = Read-Host -AsSecureString 'Backup passphrase (>=16 chars)' | ForEach-Object { [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($_)) }
$env:SUPABASE_URL = 'https://<prod-project-ref>.supabase.co'
$env:SUPABASE_SERVICE_ROLE_KEY = Read-Host -AsSecureString 'Prod service_role key (never saved)' | ForEach-Object { [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($_)) }
node tools/backup/nurture-backup.mjs export --supabase --out 'D:\NurtureBackups'
$latest = (Get-ChildItem 'D:\NurtureBackups' -Filter 'nurture-*.nbk' | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
node tools/backup/nurture-backup.mjs verify $latest
node tools/backup/nurture-backup.mjs restore $latest --to-sqlite "D:\NurtureBackups\drill-$(Get-Date -Format 'yyyyMMdd').sqlite"
Remove-Item Env:NURTURE_BACKUP_PASSPHRASE, Env:SUPABASE_SERVICE_ROLE_KEY
```

- **Pass:** `verify` and `restore` report matching row counts and SHA-256 hashes. Keep `.nbk`, manifest, and report together, plus a second copy on another drive.
- **Recovery scope distinction:**
  - *Single-record recovery:* restore an individual row into `public.*` preserving all `NOT NULL` columns (verified on staging `public.observations`).
  - *Complete database recovery:* requires restoring all `public` tables in foreign-key order (or a full Postgres dump); Free plan has no automatic PITR.
  - *Auth recovery:* `auth.users`, `auth.identities`, sessions and MFA are **not** included in `public`-schema exports; restoring Auth requires a Supabase dashboard/superuser backup or Admin API re-provisioning.

## 8. Physical device acceptance checklist (staging: `preview-v54-staging.nurture-beta.pages.dev`)

Use the two dedicated synthetic accounts (`diogo-staging` and `mafalda-staging`) from the local credentials file (`D:\AI Projects\Nurture-Staging\private\device-acceptance-credentials.txt`). Test across **Android Chrome + installed PWA**, **iPhone Safari + installed PWA**, and **Windows desktop (Edge/Chrome)**:

| # | Area | Step & Expected Result |
|---|---|---|
| 1 | Install & Version | Open staging URL, install PWA on Android & iPhone; More → About shows `5.4.2-rc.1` |
| 2 | Two-device sync | Sign in as Diogo on device A and Mafalda on device B; both see `Eva Staging` and "Synced" |
| 3 | Core records | Log feeding, sleep, diaper and growth (with posture) on A; verify all appear on B within 1 min |
| 4 | Nutrition & Growth | Open Nutrition & Growth Intelligence; verify charts, percentiles and totals update from synced records |
| 5 | Family Intelligence | Open Family hub; verify timeline attribution, briefings and print preview |
| 6 | Handover & Tasks | Acknowledge seeded handover note and complete/reopen seeded task on B; verify state syncs to A |
| 7 | Offline & Reconnect | Enable Airplane mode on A, close/reopen PWA, log a feed ("Offline"); reconnect and verify outbox syncs to B |
| 8 | PWA Update | Reload twice after a new staging deploy; confirm updated version and zero local data loss |

## 9. PWA upgrade behaviour

- The new service worker installs in the background, precaches the new assets and deletes the old `nurture-*` caches when activated.
- The update takes effect on the next full reload.
- An installed PWA may keep the old version until all its windows are closed.
- Data in IndexedDB is never touched by the service worker.
