#!/usr/bin/env node
// Nurture V5.0 — Encrypted cloud backup, integrity manifest and ISOLATED restoration tool.
// Zero dependencies (Node >= 22.13: node:crypto + node:sqlite). Never writes to any remote database.
//
//   export   --supabase | --from-json <plain.json>   --out <dir outside the repo>
//            Supabase mode reads SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY from the environment (read-only GETs).
//   verify   <backup.nbk> [--manifest <manifest.json>]
//   restore  <backup.nbk> --to-sqlite <new-file.sqlite> [--manifest <manifest.json>]
//            Creates a NEW local SQLite file (refuses URLs and existing files), restores every table and
//            reconciles row counts, per-table content hashes and referential integrity.
//
// Passphrase: NURTURE_BACKUP_PASSPHRASE (>= 16 chars). It is never written anywhere.
// See docs/BACKUP_AND_RECOVERY.md.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FORMAT = 'nurture-backup/v1';
export const TABLES = [
  'families', 'family_memberships', 'caregiver_invitations', 'babies', 'care_records',
  'growth_measurements', 'appointments', 'observations', 'profiles', 'user_privacy_settings',
  'notification_preferences', 'beta_allowlist',
];
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

// ---------- canonical hashing ----------
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
  }
  return JSON.stringify(value === undefined ? null : value);
}
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
function sortRows(rows) {
  return [...rows].sort((a, b) => String(a.id ?? a.user_id ?? a.email ?? canonical(a)).localeCompare(String(b.id ?? b.user_id ?? b.email ?? canonical(b))));
}
export function tableHash(rows) {
  return sha256(canonical(sortRows(rows)));
}

// ---------- encryption ----------
function requirePassphrase(passphrase) {
  const p = passphrase ?? process.env.NURTURE_BACKUP_PASSPHRASE;
  if (!p || p.length < 16) throw new Error('NURTURE_BACKUP_PASSPHRASE must be set (>= 16 characters).');
  return p;
}
export function encrypt(plaintext, passphrase) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(requirePassphrase(passphrase), salt, 32, SCRYPT);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(FORMAT));
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const header = Buffer.from(JSON.stringify({ format: FORMAT, kdf: 'scrypt', ...SCRYPT, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64') }));
  const len = Buffer.alloc(4);
  len.writeUInt32BE(header.length);
  return Buffer.concat([len, header, ct]);
}
export function decrypt(blob, passphrase) {
  const hlen = blob.readUInt32BE(0);
  const header = JSON.parse(blob.subarray(4, 4 + hlen).toString('utf8'));
  if (header.format !== FORMAT) throw new Error('Unknown backup format');
  const key = crypto.scryptSync(requirePassphrase(passphrase), Buffer.from(header.salt, 'base64'), 32, { N: header.N, r: header.r, p: header.p, maxmem: SCRYPT.maxmem });
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(header.iv, 'base64'));
  decipher.setAAD(Buffer.from(FORMAT));
  decipher.setAuthTag(Buffer.from(header.tag, 'base64'));
  return Buffer.concat([decipher.update(blob.subarray(4 + hlen)), decipher.final()]);
}

// ---------- safety guards ----------
export function assertOutsideRepo(target) {
  const abs = path.resolve(target);
  const rel = path.relative(REPO_ROOT, abs);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    throw new Error(`Refusing to write backups inside the Git repository (${abs}). Choose a directory outside ${REPO_ROOT}.`);
  }
}
export function assertIsolatedSqliteTarget(target) {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(String(target))) throw new Error('Restore target must be a local SQLite file path, never a database URL.');
  if (fs.existsSync(target)) throw new Error(`Restore target ${target} already exists; restoration never overwrites. Choose a new file.`);
}

// ---------- export ----------
export function buildSnapshot(tables, source) {
  const out = { format: FORMAT, createdAt: new Date().toISOString(), source, tables: {} };
  for (const t of TABLES) out.tables[t] = sortRows(Array.isArray(tables?.[t]) ? tables[t] : []);
  return out;
}
export function buildManifest(snapshot, encryptedBlob) {
  const tables = {};
  for (const [name, rows] of Object.entries(snapshot.tables)) tables[name] = { rows: rows.length, sha256: tableHash(rows) };
  return {
    format: FORMAT,
    createdAt: snapshot.createdAt,
    source: snapshot.source,
    containsPersonalData: false, // manifest holds only counts and hashes
    encryptedSha256: encryptedBlob ? sha256(encryptedBlob) : null,
    tables,
  };
}
async function fetchSupabaseTables() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for --supabase export.');
  const tables = {};
  for (const t of TABLES) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const res = await fetch(`${url}/rest/v1/${t}?select=*`, {
        method: 'GET',
        headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}`, 'Range-Unit': 'items' },
      });
      if (!res.ok) throw new Error(`Export of ${t} failed: HTTP ${res.status}`);
      const page = await res.json();
      rows.push(...page);
      if (page.length < 1000) break;
    }
    tables[t] = rows;
  }
  return tables;
}
export function writeBackup(snapshot, outDir, passphrase) {
  assertOutsideRepo(outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const stamp = snapshot.createdAt.replace(/[:.]/g, '-');
  const blob = encrypt(Buffer.from(JSON.stringify(snapshot)), passphrase);
  const manifest = buildManifest(snapshot, blob);
  const file = path.join(outDir, `nurture-${stamp}.nbk`);
  const mfile = path.join(outDir, `nurture-${stamp}.manifest.json`);
  fs.writeFileSync(file, blob, { mode: 0o600 });
  fs.writeFileSync(mfile, JSON.stringify(manifest, null, 2));
  return { file, manifestFile: mfile, manifest };
}

// ---------- verify ----------
export function verifyBackup(blob, manifest, passphrase) {
  const problems = [];
  if (manifest?.encryptedSha256 && sha256(blob) !== manifest.encryptedSha256) problems.push('encrypted file checksum mismatch');
  let snapshot;
  try {
    snapshot = JSON.parse(decrypt(blob, passphrase).toString('utf8'));
  } catch (err) {
    return { ok: false, problems: [...problems, `decryption/authentication failed: ${err.message}`] };
  }
  const actual = buildManifest(snapshot, null).tables;
  for (const [t, m] of Object.entries(manifest?.tables || {})) {
    if (!actual[t]) problems.push(`table ${t} missing`);
    else if (actual[t].rows !== m.rows || actual[t].sha256 !== m.sha256) problems.push(`table ${t} content mismatch`);
  }
  return { ok: problems.length === 0, problems, snapshot };
}

// ---------- isolated restoration + reconciliation ----------
export function referentialCheck(tables) {
  const ids = (t) => new Set((tables[t] || []).map((r) => r.id));
  const fam = ids('families');
  const babies = new Map((tables.babies || []).map((b) => [b.id, b.family_id]));
  const issues = [];
  for (const t of ['family_memberships', 'caregiver_invitations', 'babies']) {
    for (const r of tables[t] || []) if (!fam.has(r.family_id)) issues.push(`${t}:${r.id} -> missing family`);
  }
  for (const t of ['care_records', 'growth_measurements', 'appointments', 'observations']) {
    for (const r of tables[t] || []) {
      if (!fam.has(r.family_id)) issues.push(`${t}:${r.id} -> missing family`);
      if (r.baby_id !== undefined && r.baby_id !== null) {
        if (!babies.has(r.baby_id)) issues.push(`${t}:${r.id} -> missing baby`);
        else if (babies.get(r.baby_id) !== r.family_id) issues.push(`${t}:${r.id} -> baby belongs to another family`);
      }
    }
  }
  return issues;
}

export async function restoreToSqlite(snapshot, target, manifest) {
  assertIsolatedSqliteTarget(target);
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(target);
  try {
    db.exec('PRAGMA foreign_keys = ON;');
    for (const t of TABLES) {
      db.exec(`CREATE TABLE "${t}" (rowkey TEXT PRIMARY KEY, id TEXT, family_id TEXT, baby_id TEXT, data TEXT NOT NULL);`);
      const ins = db.prepare(`INSERT INTO "${t}" (rowkey, id, family_id, baby_id, data) VALUES (?, ?, ?, ?, ?)`);
      db.exec('BEGIN');
      for (const r of snapshot.tables[t] || []) {
        const rowkey = String(r.id ?? (r.user_id && r.device_id ? `${r.user_id}:${r.device_id}` : r.user_id ?? r.email ?? canonical(r)));
        ins.run(rowkey, r.id ?? null, r.family_id ?? null, r.baby_id ?? null, canonical(r));
      }
      db.exec('COMMIT');
    }
    // Read everything back FROM SQLITE and reconcile against the manifest
    const restored = {};
    for (const t of TABLES) restored[t] = db.prepare(`SELECT data FROM "${t}"`).all().map((row) => JSON.parse(row.data));
    const expected = manifest?.tables || buildManifest(snapshot, null).tables;
    const tableReport = {};
    let ok = true;
    for (const t of TABLES) {
      const rows = restored[t].length;
      const hash = tableHash(restored[t]);
      const match = rows === (expected[t]?.rows ?? 0) && (expected[t] ? hash === expected[t].sha256 : rows === 0);
      tableReport[t] = { rows, contentMatch: match };
      if (!match) ok = false;
    }
    const fkIssues = referentialCheck(restored);
    return { ok: ok && fkIssues.length === 0, target, tables: tableReport, referentialIssues: fkIssues };
  } finally {
    db.close();
  }
}

// ---------- CLI ----------
function arg(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}
async function main(argv) {
  const [cmd, ...args] = argv;
  if (cmd === 'export') {
    const out = arg(args, '--out');
    if (!out) throw new Error('--out <dir> required');
    let tables;
    let source;
    if (args.includes('--supabase')) { tables = await fetchSupabaseTables(); source = 'supabase-rest'; }
    else if (arg(args, '--from-json')) {
      const raw = JSON.parse(fs.readFileSync(arg(args, '--from-json'), 'utf8'));
      tables = raw.tables || raw; source = 'json-file';
    } else throw new Error('Use --supabase or --from-json <file>');
    const res = writeBackup(buildSnapshot(tables, source), out);
    console.log(JSON.stringify({ ok: true, file: res.file, manifest: res.manifestFile, tables: res.manifest.tables }, null, 2));
  } else if (cmd === 'verify') {
    const file = args[0];
    const mf = arg(args, '--manifest') || file.replace(/\.nbk$/, '.manifest.json');
    const res = verifyBackup(fs.readFileSync(file), JSON.parse(fs.readFileSync(mf, 'utf8')));
    console.log(JSON.stringify({ ok: res.ok, problems: res.problems }, null, 2));
    if (!res.ok) process.exitCode = 2;
  } else if (cmd === 'restore') {
    const file = args[0];
    const target = arg(args, '--to-sqlite');
    if (!target) throw new Error('--to-sqlite <new file> required (restoration is isolated; no remote targets).');
    const mf = arg(args, '--manifest') || file.replace(/\.nbk$/, '.manifest.json');
    const manifest = JSON.parse(fs.readFileSync(mf, 'utf8'));
    const v = verifyBackup(fs.readFileSync(file), manifest);
    if (!v.ok) { console.log(JSON.stringify({ ok: false, problems: v.problems }, null, 2)); process.exitCode = 2; return; }
    const report = await restoreToSqlite(v.snapshot, target, manifest);
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 3;
  } else {
    console.log('Usage: nurture-backup.mjs export|verify|restore ... (see header)');
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((err) => { console.error('ERROR:', err.message); process.exitCode = 1; });
}
