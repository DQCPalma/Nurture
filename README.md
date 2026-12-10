# Nurture — Baby Care Intelligence

**Version 4.3.1 · Private pilot · Nurture Light + Orbit Dark**

A local-first baby care platform for families: feeding, nappies, sleep, growth, health, reminders, family accounts, and educational guidance. Previously developed as Francisco — Baby Care Intelligence.

## Quick start (Windows)

1. Install Python 3.11+.
2. Run `Abrir_Francisco_V43_Windows.cmd` (legacy filename kept for compatibility), or use `python server.py` with `FRANCISCO_SINGLE_FAMILY=1` in your environment.
3. Open http://localhost:8765 and use synthetic data for initial testing.
4. Open Família → Criar família, then invite a second caregiver from another browser profile. See [registration hotfix](HOTFIX_V431.md).

The local standalone HTML preview does not create server accounts. Keep the existing server URL, database path, and browser profile when upgrading; export a protected backup first. Do not copy real data into this repository.

## Repository map

| Path | Purpose |
|---|---|
| `www/` | Current V4.3.x Web/PWA, UI, local rules, growth references, sync, backup |
| `src/v44/` | V4.4 modular boundaries (domain, legacy migration, persistence, auth, incremental sync) |
| `supabase/` | V4.4 Supabase/PostgreSQL schema, RLS policies, incremental sync RPCs, SQL security tests |
| `demo/` | Synthetic-data browser demo builder (`demo/dist` + V4.4 demo at `demo/dist/v44/`) |
| `server.py` | Python/SQLite private family API (coexists with V4.4 cloud foundation) |
| `native/windows/` | Electron wrapper |
| `native/mobile/` | Capacitor wrapper |
| `deploy/` | Private server configuration |
| `test_*.py`, `test_*.cjs` | Synthetic automated tests |
| `docs/` | Product context, roadmap, architecture and handover |
| `V43.md`, `HOTFIX_V431.md` | Private deployment and latest fix |

## Project status

Web and API code available; native installers, remote deployment, secure mobile session persistence, real push delivery and physical alarm testing remain pending. The app is a private pilot, not a medical device or production-certified service. Do not rely on it as the sole newborn feeding alarm. Clinical content and growth algorithms require independent review.

## Development

Read [AGENTS.md](AGENTS.md), [roadmap](docs/ROADMAP.md), [architecture](docs/ARCHITECTURE.md), [project handover](docs/HANDOVER.md), [security](SECURITY.md), and [source references](FONTES.md). See [native builds](NATIVE_BUILD.md), [deployment](PRIVATE_DEPLOYMENT.md), [historical notes](docs/LEGACY_README.md), [test reports](TESTES_V431.md), and [changelog](CHANGELOG.md).

The product-facing name is Nurture. Legacy database/storage keys, API headers, app IDs and launcher filenames intentionally remain unchanged to preserve compatibility. The Git repository is intended to be private; no real baby profiles, backups, credentials, or personal documents are included.
