# Nurture V5.4.0-rc.1 — Private Beta Upgrade Runbook

Moves the live family beta from client V4.9.2 to V5.4.0-rc.1. **Do not start without the approval checklist in
`RECOVERY_AND_ROLLBACK_RUNBOOK.md`, section 5.**

## 1. What changes

| Layer | Change |
|---|---|
| Client (Cloudflare Pages) | V4.9.2 → V5.4.0-rc.1. One static deployment |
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

## 3. Before the upgrade (T−1 day)

1. Record the live deployment id: Cloudflare Pages → `nurture-beta` → Production → current deployment (`07a8f3ba` = V4.9.2). It is the rollback target.
2. Take a cloud backup on a trusted machine, outside the repository (`docs/BACKUP_AND_RECOVERY.md`): `export`, `verify`, `restore --to-sqlite`. Keep the reconciliation report.
3. Ask every caregiver to open the app online once, so pending changes are sent. Note the households that are rarely online.
4. Confirm CI on the release commit is green, including `real-schema-sync` and `browser-smoke`.
5. Complete the manual device tests (recovery runbook, section 6) on the synthetic preview.

## 4. Build and deploy (after approval)

```bash
cd app-v45
VITE_SUPABASE_URL=<live project URL> VITE_SUPABASE_ANON_KEY=<anon key> npm ci && npm run build
# check: dist/precache-manifest.json version is 5.4.0-rc.1, dist/sw.js cache name ends in v5.4.0-rc.1
npx wrangler pages deploy dist --project-name nurture-beta --branch preview-v54-live-check
```
1. On the preview URL, sign in with a synthetic beta account only (never a family account) and run the smoke list in section 5.
2. Promote that exact deployment to production in Cloudflare (no rebuild).
3. Keep the old deployment. Do not delete it.

## 5. Verification after deployment

- [ ] The app shows version 5.4.0-rc.1 (More → About) after one reload. The service worker replaced the `v4.9.2` cache.
- [ ] The synthetic account sees its family, babies and records; the Family hub shows "Synced" within a minute.
- [ ] A record saved on device A appears on device B; a handover note can be marked as read on B.
- [ ] Airplane mode: a record is saved, the hub shows "Offline"; it is sent when back online.
- [ ] A V4.9.2 device that has not upgraded yet still syncs (keep one old browser profile for this).
- [ ] No errors in the Supabase logs for `nurture_push_sync_op` / `nurture_pull_sync_events` beyond normal 401s.

## 6. PWA upgrade behaviour

- The new service worker installs in the background, precaches the new assets and deletes the old `nurture-*` caches when activated.
- The update takes effect on the next full reload.
- An installed PWA may keep the old version until all its windows are closed.
- Data in IndexedDB is never touched by the service worker.
