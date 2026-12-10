# Nurture — Cloud backup & recovery (V5.0)

Tool: `tools/backup/nurture-backup.mjs`. Needs Node ≥ 22.13 and has no dependencies. It is free and needs no
paid infrastructure.

## Guarantees
- **Encrypted at rest:** AES-256-GCM with a key derived by scrypt (N=2^15) from `NURTURE_BACKUP_PASSPHRASE`
  (≥ 16 chars). The passphrase is never written anywhere. GCM authentication detects any change to the file.
- **Outside Git:** the tool refuses to write anywhere inside the repository.
- **Integrity manifest** (`*.manifest.json`, no personal data): row counts and the SHA-256 of each table's
  canonical JSON, plus the SHA-256 of the encrypted file.
- **No production overwrite:** the tool never writes to a remote database. `restore` only creates a **new** local
  SQLite file. It refuses database URLs and existing files.
- **Reconciliation after restore:** every table is read back *from SQLite*. Row counts and content hashes must
  match the manifest. Referential checks cover:
  - memberships, invitations and babies → an existing family;
  - records, growth, appointments and observations → an existing family and a baby **of the same family**.

## Procedure
```bash
export NURTURE_BACKUP_PASSPHRASE='<long passphrase kept in a password manager>'
# 1. Export (read-only GETs with the service-role key, run only on a trusted machine)
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<key> \
  node tools/backup/nurture-backup.mjs export --supabase --out "D:/NurtureBackups"
# 2. Verify the file against its manifest
node tools/backup/nurture-backup.mjs verify "D:/NurtureBackups/nurture-<stamp>.nbk"
# 3. Isolated restoration drill + reconciliation report
node tools/backup/nurture-backup.mjs restore "D:/NurtureBackups/nurture-<stamp>.nbk" --to-sqlite "D:/NurtureBackups/drill-<date>.sqlite"
```
A plain JSON export (`{ "tables": { "<table>": [rows] } }`) can be encrypted with `export --from-json <file>`.
Delete the plain file afterwards.

Recommended routine: back up before every migration, plus weekly. Keep 2 copies on different media. Run the
restore drill monthly and record the report next to the backup (the report contains counts only).

## Verified
- Synthetic fixtures: encrypt → verify → restore → reconcile all pass. A tampered file, a wrong passphrase,
  cross-family baby references, writing inside the repo, URL targets and existing targets are all rejected
  (`test_v50_commercial.cjs`).
- A manual CLI drill on synthetic data passed on Windows (Node 24).

## Not available / not verified (launch gates)
- **Auth users** (`auth.users`) are not exported. Passwords cannot be exported. After a disaster, users would
  have to reset their passwords (memberships are restored by user id only if the Auth project survives).
- **PostgreSQL-level restore** (schema + RLS + functions) is not automated. The schema can be rebuilt from
  `supabase/migrations/*`, but loading the rows back into PostgreSQL has not been drilled.
- **Point-in-time recovery** is not available on Supabase Free. RPO = time since the last manual backup.
- No scheduled automatic backup exists. Someone has to run the export.
