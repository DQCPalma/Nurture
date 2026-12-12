# Nurture V5.3 — Family Intelligence Architecture

Release candidate `5.3.0-rc.1`, branch `feature/v53-family-intelligence`, based on V5.2.0-rc.1 (`365a541`). Not deployed to production.

## 1. Modules

Everything runs on the device. No external AI, no new infrastructure, no database migration, no Edge Function change.

| Module | Responsibility |
|---|---|
| `src/v44/family/familyEngine.js` | Access scope, family/baby isolation, totals (24 h, calendar day, 7 full days), timeline, attribution, freshness, duplicates, handover, tasks, calendar |
| `src/v44/family/briefings.js` | Daily, evening and weekly briefings in PT-PT/EN/ES; share text |
| `src/v44/family/contextRetrieval.js` | Scoped, minimised context retrieval; consent interface; deterministic question answering |
| `app-v45/src/components/FamilyHub.tsx` | Family hub: overview, handover, briefings, timeline, tasks, ask, print sheet |
| `app-v45/src/lib/familyStrings.ts` | UI strings as `[pt-PT, en, es-ES]` tuples |

## 2. Rules the engine enforces

- **Scope first.** Every call needs a scope. An account scope is accepted only if its namespace is exactly `acct:{userId}:fam:{familyId}`. Revoked, signed-out or mismatched scopes return no data.
- **Isolation by id.** Records from another family or an unknown baby are excluded and counted. Babies are never matched by name.
- **Recorded is not performed.** The timeline shows who saved a record. There are no per-caregiver totals, rankings or workload figures.
- **No next feed.** The handover lists gaps between past feeds. It never derives a feeding time.
- **Nothing is dropped.** Identical records less than 5 minutes apart are flagged as possible duplicates and still count.
- **Missing is not zero.** Unrecorded totals are `null`. Comparisons appear only when both periods have enough records (weekly: 4 recorded days in each).

### Attribution

| Kind | Meaning |
|---|---|
| `verified_account` | Server-stamped `created_by` on a synced record. Identifies the account; the displayed name is self-declared |
| `this_device_pending` | Saved here, not yet acknowledged by the server |
| `self_declared` | A name was typed, with no server identity |
| `simulated` | Demo data |

### Freshness

`synced` requires a complete real sync within 15 minutes, online, with no pending changes or conflicts, and a membership confirmed by the server in this session. Every other state (`stale`, `offline`, `pending`, `conflict`, `never_synced`, `access_unconfirmed`, `local_only`, `simulated`, `no_access`) is shown as such.

## 3. Coordination records

Handover notes, acknowledgements and tasks are ordinary `observations` records with a `coord` object inside the existing JSON payload:

```
{ v: 1, kind: 'handover' | 'handover_ack' | 'task' | 'task_state', ref?, due?, category?, done? }
```

Since V5.4 the same data is also written as a prefix of the note, for example
`[nurture:task due=2026-12-12T09:00:00.000Z cat=care] Buy diapers`. V4.9.2–V5.3 clients rebuild the JSON payload
when they edit a record, but keep the note, so the prefix survives. Those clients show the prefix as text. Anything
malformed is read as an ordinary note; nothing is deleted.

They reuse existing row-level security, the outbox, revisions and conflict handling. Acknowledgements and task changes are append-only, so two caregivers completing a task at once produce two facts and no conflict.

## 4. What is real, local or simulated

| Capability | Status |
|---|---|
| Summaries, briefings, answers, duplicate flags | Implemented, calculated on the device |
| Handover notes, acknowledgements, tasks, appointments | Use the existing family sync when signed in. Since V5.4 verified end to end against the real schema and RPCs on PostgreSQL 16 (`tests/integration/v54_real_sync.mjs`); **not yet against the hosted Supabase project** |
| Same features signed out | This device only, labelled so |
| Running sleep timer | This device only |
| Copy, share, print | Only on an explicit tap; name and notes are opt-in |
| Demo caregivers, records and sync | Simulated, labelled so |
| External AI | Not available. Requests are refused even with consent |

## 5. Accuracy changes to V5.2

- The WHO reference interpolates between monthly LMS rows. Checked against the official WHO daily tables (0–1826 days, both sexes, up to ±3 SD), the largest z-score difference was 0.14, for weight in the first two weeks, and 0.03 otherwise. The app now says "approximate" and the engine exposes the bound (0.15 / 0.04).
- Length posture (lying/standing) can be recorded. A value is converted by the WHO 0.7 cm offset only when the recorded posture differs from the one WHO uses at that age. Unrecorded posture is reported as assumed. Velocity is not calculated across a posture change.
- Gaps between sleep records carry `confirmedAwake: false` and are no longer labelled as awake time.
- All 28 milestones were compared with the CDC 2022 checklists. Wrong, merged or misattributed items were corrected and each now quotes one original item. PT and ES labels are unofficial translations.

## 6. Limitations

- Tasks do not trigger alarms or notifications. Keep an independent alarm.
- V5.3 and older clients show coordination records as observations with a visible `[nurture:…]` prefix. If someone deletes that prefix while editing, the record becomes a plain note.
- Length posture has no second copy: an edit in an older client resets it to "not recorded" (never to a wrong value).
- The server does not change `scheduled_at`, `observed_at` or `measured_at` on update. To move an appointment, delete it and add it again.
- Account names come from records; there is no verified display name.
- Question answering is keyword matching and covers a small set of factual questions.
- Outside demo mode the hub needs at least one baby.

### Would need a future schema change

- Family-wide tasks not tied to a baby (`observations.baby_id` is required).
- Verified caregiver display names and assigning a task to a member.
- Server-side task reminders, shared sleep timers, structured care shifts.
- Server-side rejection of malformed `coord` data.
