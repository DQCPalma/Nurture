# Nurture — development instructions

- Preserve existing data, backup formats and API compatibility. Make migrations explicit and reversible.
- Build on the existing V4.3.1 code, not a fresh unrelated scaffold. Keep Nurture Light and Orbit Dark.
- Work on feature branches; test with synthetic data; document changes and limitations. Never commit clinical data, family credentials, backups or push keys.
- Do not claim a native build, remote deployment, clinical validation or live push delivery without evidence.
- Use reliable clinical sources; never change a clinician's plan automatically, diagnose, or invent growth values. Maintain an independent alarm warning.
- Each release must include a working browser demo or explicitly explain why unavailable, source code, and test results. No real data in public demos.
- Avoid unnecessary LLM calls and infrastructure costs; local deterministic rules first. Do not send sensitive records to external AI without explicit consent and privacy review.
- Keep V4.4+ commercial cloud modules under `src/v44/` and `supabase/` strictly decoupled from the active V4.3.x private server (`server.py`, `www/`). Never auto-merge babies by name, discard shared-timestamp records, or upload data without explicit user authorization.
