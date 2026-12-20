# Nurture V5.0 — Privacy disclosure drafts (NOT legal advice; pending counsel review)

These are based on what the code does in `feature/v50-commercial-edition`. Re-check them against the deployed
configuration before submitting anything.

## Data inventory
| Data | When | Where | Purpose | Shared with third parties | User control |
|---|---|---|---|---|---|
| Baby profile & care records (feeds, diapers, sleep, growth, health notes, appointments) | always (local); only if family sync is used (cloud) | device IndexedDB; Supabase (EU region; verify project region) | app functionality, family sync | no (Supabase/Cloudflare act as processors) | edit/delete records; delete local data; delete account |
| Email address, password hash | only with a cloud account | Supabase Auth | sign-in, account recovery | no | delete account (Auth user removed) |
| Family memberships, invitations (invitee email, hashed token) | family sync | Supabase | sharing | no | leave family, revoke, delete account |
| Privacy & notification preferences, device time zone | cloud account | Supabase | honour consent, quiet hours | no | change in app; deleted with account |
| Push subscription (endpoint + public keys, random device id) | notifications enabled | Supabase; browser push service (Google FCM / Apple / Mozilla) carries the encrypted, generic message | notifications | push service only (generic text, end-to-end encrypted payload) | disable on device; removed on account deletion |
| Notification ledger (kind, times, status) | notifications enabled | Supabase, pruned after 30 days | dedupe, expiry, acknowledgement | no | deleted with account |
| Rate-limit events (user id, action, time) | abuse protection | Supabase | security | no | removed with account |
| Deletion audit (SHA-256 of user id, status, counts) | account deletion | Supabase | prove completion, idempotency | no | kept (contains no direct identifier) |

Not collected: advertising IDs, location, contacts, analytics or telemetry, crash reporting, and no data is sent
to external AI.

## Google Play — Data safety (draft answers)
- Collects data: **Yes**. Shares data: **No**.
- Personal info → Email address: collected, required for the cloud account only, used for account management.
- Health and fitness → Health info: collected, optional (cloud sync), used for app functionality.
- App activity / identifiers: no advertising ID. A random device id is used for notifications (App info and
  performance → none).
- Encrypted in transit: **Yes** (HTTPS/TLS; push payloads are encrypted per RFC 8291).
- Users can request deletion: **Yes**, in the app (More → Account and personal data → Permanently delete account).
  Also publish the web deletion URL the Play policy requires (to do: a page describing the in-app path plus a
  support contact).

## Apple App Store — App Privacy (draft)
- Data linked to the user: Contact Info → Email Address (App Functionality); Health & Fitness → Health
  (App Functionality, only with sync).
- Data not linked to the user: none collected.
- Tracking: **No**.
- In-app account deletion: provided (required by App Store Review Guideline 5.1.1(v)).

## Microsoft Store
- Privacy policy URL required (draft: `demo/privacy/`, final URL pending legal review).
- Capabilities: internet client only.

## Health / medical positioning (all stores)
- Not a medical device; no diagnosis, no treatment advice, no automatic changes to a clinician's plan.
- Reminders are convenience only. Always keep an independent alarm (shown in the app).
- Avoid "medical", "clinical" and "accurate alarm" claims in store text.
