# Nurture V5.4.1-rc.1 — Private Beta Upgrade Runbook

Moves the live family beta from client V4.9.2 to V5.4.1-rc.1. **Do not start without the approval checklist in
`RECOVERY_AND_ROLLBACK_RUNBOOK.md`, section 5.**

## 1. What changes

| Layer | Change |
|---|---|
| Client (Cloudflare Pages) | V4.9.2 → V5.4.1-rc.1. One static deployment |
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
| Production configuration | A local production build of 5.4.1-rc.1 with the live project URL and anon key passes `tools/release/preflight.mjs production` (one Supabase origin, anon role only) |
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

- [ ] The app shows version 5.4.1-rc.1 (More → About) after one reload. The service worker replaced the `v4.9.2` cache.
- [ ] The synthetic account sees its family, babies and records; the Family hub shows "Synced" within a minute.
- [ ] A record saved on device A appears on device B; a handover note can be marked as read on B.
- [ ] Airplane mode: a record is saved, the hub shows "Offline"; it is sent when back online.
- [ ] A V4.9.2 device that has not upgraded yet still syncs (keep one old browser profile for this).
- [ ] No errors in the Supabase logs for `nurture_push_sync_op` / `nurture_pull_sync_events` beyond normal 401s.

## 7. Backup and integrity verification (outside GitHub)

Run on a trusted machine. Write files only to a folder outside the repository, for example `D:/NurtureBackups`; the tool refuses paths inside the repo.
```bash
export NURTURE_BACKUP_PASSPHRASE='<≥16 chars, stored in a password manager>'
SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<service key, never saved to a file> \
  node tools/backup/nurture-backup.mjs export --supabase --out "D:/NurtureBackups"
node tools/backup/nurture-backup.mjs verify  "D:/NurtureBackups/nurture-<stamp>.nbk"
node tools/backup/nurture-backup.mjs restore "D:/NurtureBackups/nurture-<stamp>.nbk" --to-sqlite "D:/NurtureBackups/drill-<date>.sqlite"
```
Then:
- **Pass:** `verify` and `restore` both report matching row counts and hashes. Keep the `.nbk`, the manifest and the report together, and keep a second copy on another drive.
- **Fail:** do not upgrade.
- **What this does and does not prove:** the export is complete and readable. It does **not** prove the hosted project can be restored. Restoring into PostgreSQL or Supabase, Auth users and point-in-time recovery are untested (see the recovery runbook, section 4).

## 8. Device checklist (synthetic preview, then synthetic account on the live check)

Do each item on iPhone (Safari, added to Home Screen), Android (Chrome, installed) and Windows (Edge or Chrome):

| # | Step | Expected |
|---|---|---|
| 1 | Open the URL, install to home screen / install app | App opens full screen; version shown in More |
| 2 | Log a feed, a diaper and a sleep | They appear on Today and in History |
| 3 | Switch PT → EN → ES, then light/dark | All text changes; nothing overlaps |
| 4 | Airplane mode, close and reopen the app, log a feed | App opens; record saved; Family shows "Offline" |
| 5 | Turn the network back on | Family shows "Synced" (live check only) |
| 6 | Family → Briefings → Print | Print preview shows the appointment summary only |
| 7 | Reload twice after a new deployment | New version shown; records still there |
| 8 | Live check only: device B sees device A's record within a minute | — |

## 9. PWA upgrade behaviour

- The new service worker installs in the background, precaches the new assets and deletes the old `nurture-*` caches when activated.
- The update takes effect on the next full reload.
- An installed PWA may keep the old version until all its windows are closed.
- Data in IndexedDB is never touched by the service worker.
