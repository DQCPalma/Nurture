# Nurture V4.4 — Modular Frontend & Gradual Migration Strategy

## Boundaries established in `src/v44/`

| Layer | Path | Responsibility |
|---|---|---|
| Domain | `src/v44/domain/schema.js` | Canonical record types, ID validation, timestamp/timezone analysis, sync op builders |
| Data migration | `src/v44/migration/legacyMigration.js` | Safe read-only preview & authorized migration of legacy plain/encrypted Nurture backups |
| Local persistence | `src/v44/persistence/localAdapter.js` | IndexedDB-ready persistence boundary + non-destructive legacy `localStorage` adapter |
| Authentication | `src/v44/auth/authBoundary.js` | Zero-Setup auth interface (simulated in V4.4; Supabase Auth in V4.5) |
| Cloud sync | `src/v44/sync/incrementalSync.js` | Incremental sync engine (stable IDs, revisions, tombstones, idempotency keys) |
| UI | `www/` (current) → `app/` (V4.5+ Vite/React/TS) | Presentation layer; consumes domain/persistence/auth/sync adapters |

## Gradual React + TypeScript + Vite Migration (Strangler-Fig)

1. **V4.4 (this release):** Keep `www/` untouched and stable for existing V4.3.x users. Establish pure JS UMD modules under `src/v44/` with zero runtime dependencies.
2. **V4.5 (Zero Setup Cloud):** Introduce a Vite + React + TypeScript shell for new commercial flows (Zero-Setup onboarding, Supabase Auth, migration wizard, cloud status) consuming the tested `src/v44/` domain and migration contracts. Deploy static assets to Cloudflare Pages.
3. **V4.6+:** Migrate individual screens (Dashboard, History, Growth, Reports, Settings) incrementally while preserving **Nurture Light** and **Orbit Dark** design tokens, offline-first IndexedDB persistence, and full backup compatibility.
