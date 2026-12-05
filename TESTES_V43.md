# V4.3 test report

Passed in this environment using synthetic data:
- `python test_v43.py`: actual local TLS with ephemeral self-signed cert explicitly trusted by test client; Secure/HttpOnly cookie; PWA manifest and SW served; private single-family gate, single-use invite, two independent authenticated clients, shared state, concurrent write rejection, wrong origin rejection, server stop/restart persistence, caregiver revocation.
- `python test_v42.py`: sessions and backup recovery.
- `python test_v41.py`: native session API and simulated push delivery.
- `node test_v42.cjs`: backup encryption, wrong password, tampering, format validation.
- `node test_merge.cjs`: merge and conflict choices.
- `node test_v4.cjs`, `node test_intelligence.cjs`: rules, growth calculations, reminders.
- `node --check www/v42.js`: syntax.
- `python test_v2.py --browser`: API test passed; Chromium navigation BLOCKED by environment (ERR_BLOCKED_BY_ADMINISTRATOR). Not a browser pass.

Not executed: PowerShell scheduled task, systemd template, real Tailscale TLS / policy, actual Android/iOS/Windows installations, actual push or background notifications, clinical or security audit. TLS test wraps local test HTTP server directly; it does not exercise a real reverse proxy. No server has been remotely provisioned. The in-chat demo is a separate simulation.
