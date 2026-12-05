# Architecture

- Frontend: HTML/CSS/JavaScript PWA, local-first persistence, shared versioned state.
- Server: Python 3.11+ and SQLite, private single-instance deployment, family auth/invites, revision-based synchronization. Use HTTPS through a private reverse proxy (e.g. Tailscale Serve), not public exposure.
- Native: Electron on Windows, Capacitor Android/iOS; source wrappers, not certified installers.
- Notifications: local scheduling and server push queue; actual cross-device delivery and locked-screen alarms unverified.
- Backup: AES-256-GCM encrypted exports, separate database recovery utility. Active local storage and SQLite are not application-encrypted.
- Knowledge: local searchable guidance and LMS growth reference estimates. No external LLM integration by default.
- Legacy identifiers: retain `francisco-care-v1`, `francisco.family.v2`, backup identifiers, `FRANCISCO_*` settings, `X-Francisco-Native` and native application IDs to avoid stranding existing users. A future migration requires explicit testing.
