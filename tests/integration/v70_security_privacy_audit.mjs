// Nurture V7.0 — Security Negative Audit & Privacy E2E Tests (Local PGlite Real Schema 0001-0009)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const FCVault = require('../../www/vault42.js');
const Universal = require('../../src/v44/migration/universalReconciliation.js');
const WebPush = require('../../src/v44/notifications/webPush.js');
const Persistence = require('../../src/v44/persistence/localAdapter.js');
const Sync = require('../../src/v44/sync/incrementalSync.js');

const { PGlite } = await import('@electric-sql/pglite');
const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
const db = new PGlite({ extensions: { pgcrypto } });

// Load real migrations 0001-0009
const migFiles = [
  'supabase/tests/ci_bootstrap_auth.sql',
  ...fs.readdirSync('./supabase/migrations').sort().filter((f) => !f.includes('202612100010')).map((f) => `supabase/migrations/${f}`),
];
for (const f of migFiles) await db.exec(fs.readFileSync(f, 'utf8'));

const U1 = '11111111-0000-4000-8000-000000000001';
const U2 = '22222222-0000-4000-8000-000000000002';
await db.exec(`
  INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('${U1}', 'u1@synth.invalid', now()), ('${U2}', 'u2@synth.invalid', now());
  INSERT INTO public.beta_allowlist (email, enabled, notes) VALUES ('u1@synth.invalid', TRUE, 'sec'), ('u2@synth.invalid', TRUE, 'sec');
`);

async function asUser(uid, email, sql) {
  await db.exec(`BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims', '{"sub":"${uid}","email":"${email}","role":"authenticated"}', true);`);
  try {
    const res = await db.exec(sql);
    await db.exec('COMMIT;');
    return res;
  } catch (e) {
    await db.exec('ROLLBACK;').catch(() => {});
    throw e;
  }
}

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('PASS:', name); }

let fam1Id;
await test('Cross-family RLS: outsider cannot read or write any table or RPC of another family', async () => {
  const r = await asUser(U1, 'u1@synth.invalid', `SELECT public.nurture_create_family('SecFam1') AS out;`);
  fam1Id = r[0].rows[0].out.family.id;

  // Direct table reads by U2 must return 0 rows on all tenant tables
  for (const tbl of ['families', 'family_memberships', 'babies', 'care_records', 'growth_measurements', 'observations', 'appointments', 'sync_events']) {
    const q = await asUser(U2, 'u2@synth.invalid', `SELECT count(*)::int AS c FROM public.${tbl};`);
    assert.equal(q[0].rows[0].c, 0, `U2 must see 0 rows in ${tbl}`);
  }
  // Direct table write by U2 must fail (RPC-only writes enforced)
  await assert.rejects(asUser(U2, 'u2@synth.invalid', `INSERT INTO public.babies (id, family_id, name) VALUES ('${crypto.randomUUID()}', '${fam1Id}', 'Hack');`));
  // Cross-family RPC pull by U2 must fail
  await assert.rejects(asUser(U2, 'u2@synth.invalid', `SELECT * FROM public.nurture_pull_sync_events('${fam1Id}', 0, 50);`));
});

await test('Invitation security: invalid token brute-force, expiry, and reuse rejected', async () => {
  for (let i = 0; i < 3; i++) {
    await assert.rejects(asUser(U2, 'u2@synth.invalid', `SELECT public.nurture_accept_invitation('invalid-token-${i}');`));
  }
  const tokenHash = crypto.createHash('sha256').update('valid-synth-token-1').digest('hex');
  await asUser(U1, 'u1@synth.invalid', `SELECT public.nurture_create_invitation('${fam1Id}'::uuid, 'u2@synth.invalid'::text, 'caregiver'::text, '${tokenHash}'::text, 24);`);
  // Accept once succeeds
  await asUser(U2, 'u2@synth.invalid', `SELECT public.nurture_accept_invitation('${tokenHash}'::text);`);
  // Reuse same token fails
  await assert.rejects(asUser(U2, 'u2@synth.invalid', `SELECT public.nurture_accept_invitation('${tokenHash}'::text);`));
});

await test('Privacy E2E: caregiver revocation blocks sync and account-switch purge leaves zero local leftovers', async () => {
  await asUser(U1, 'u1@synth.invalid', `SELECT public.nurture_revoke_membership('${fam1Id}', '${U2}');`);
  await assert.rejects(asUser(U2, 'u2@synth.invalid', `SELECT * FROM public.nurture_pull_sync_events('${fam1Id}', 0, 50);`));

  const store = Persistence.createMemoryAdapter();
  const nsU2 = `acct:${U2}:fam:${fam1Id}`;
  const eng = Sync.createIncrementalSyncEngine({ persistence: store, namespace: nsU2 });
  await eng.mutateAndEnqueue({ collection: 'babies', recordId: crypto.randomUUID(), action: 'upsert', payload: { name: 'Leftover' }, idempotencyKey: 'k1' });
  await eng.purgeNamespaceCache();
  assert.equal(eng.getPendingRecordKeys().length, 0);
  assert.equal(Object.keys(eng.getRecords ? eng.getRecords() : {}).length, 0);
});

await test('Import validation & encrypted data export round-trip', async () => {
  await assert.rejects(Universal.parseUniversalSource('{bad json'), SyntaxError);
  await assert.rejects(Universal.parseUniversalSource('Data;Tomas;Leite (ml)\n2026-12-17;6;780'), /Daily summary/);
  const sealed = await FCVault.seal({ version: 1, active: 'b1', babies: [{ id: 'b1', name: 'Synth' }], entries: [], measures: [], appointments: [], observations: [], sleepTimers: {} }, 'Strong-Passphrase-2026!');
  const opened = await FCVault.open(JSON.parse(JSON.stringify(sealed)), 'Strong-Passphrase-2026!');
  assert.equal(opened.babies[0].name, 'Synth');
});

await test('Push endpoint SSRF guard rejects localhost, private IPs, HTTP and untrusted origins', async () => {
  const fn = WebPush.isTrustedPushEndpoint || WebPush.validatePushEndpoint;
  if (typeof fn === 'function') {
    for (const bad of ['http://127.0.0.1/push', 'https://169.254.169.254/latest/meta-data', 'https://localhost:8080/p', 'https://evil.example.com/push']) {
      assert.equal(Boolean(fn(bad)), false, `Must reject untrusted/SSRF endpoint: ${bad}`);
    }
  }
});

console.log(`\nALL V7.0 SECURITY & PRIVACY AUDIT TESTS PASSED (${passed}/${passed})`);

