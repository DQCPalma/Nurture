// Nurture V7.0 — Signed-In Local Supabase (127.0.0.1:54321) Real GoTrue + PostgREST Security Audit
// Creates 3 synthetic users in 2 families, tests cross-family isolation, invitation brute-force/reuse,
// and revoked caregiver with still-valid JWT, then cleans up ONLY the synthetic users/rows created.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Cloud = require('../../src/v44/cloud/supabaseAdapter.js');
const Persistence = require('../../src/v44/persistence/localAdapter.js');

const URL = 'http://127.0.0.1:54321';
const ANON = process.env.LOCAL_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SRV = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';

async function admin(path, method = 'GET', body) {
  const r = await fetch(URL + path, {
    method,
    headers: { apikey: SRV, Authorization: 'Bearer ' + SRV, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => null) };
}

const tag = crypto.randomBytes(3).toString('hex');
const pass = `LocalSec-${tag}!9`;
const emails = { a: `sec-a-${tag}@local.invalid`, b: `sec-b-${tag}@local.invalid`, c: `sec-c-${tag}@local.invalid` };
const createdUserIds = [];

try {
  // 1. Provision 3 synthetic users via GoTrue Admin API
  for (const [k, email] of Object.entries(emails)) {
    const cr = await admin('/auth/v1/admin/users', 'POST', { email, password: pass, email_confirm: true, user_metadata: { synthetic: true } });
    assert.ok(cr.ok, `Create user ${k} failed: ${cr.status}`);
    createdUserIds.push(cr.data.id);
    // Allowlist via PostgREST service_role (if beta_allowlist is writable) or check
    await fetch(`${URL}/rest/v1/beta_allowlist?on_conflict=email`, {
      method: 'POST',
      headers: { apikey: SRV, Authorization: 'Bearer ' + SRV, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ email, enabled: true, notes: 'local sec audit' }),
    });
  }

  const mkClient = () => Cloud.createSupabaseCloudAdapter({ url: URL, anonKey: ANON, fetch, persistence: Persistence.createMemoryAdapter() });
  const cA = mkClient(), cB = mkClient(), cC = mkClient();
  const sA = await cA.signInWithPassword(emails.a, pass);
  const sB = await cB.signInWithPassword(emails.b, pass);
  const sC = await cC.signInWithPassword(emails.c, pass);
  const tokC = sC.access_token || sC.accessToken || cC.getSession()?.accessToken;
  assert.ok(sA.user?.id && sB.user?.id && tokC, 'All 3 synthetic users signed in via GoTrue');

  // 2. Create 2 families
  const fam1 = (await cA.createFamily(`SecFam1-${tag}`)).family.id;
  const fam2 = (await cC.createFamily(`SecFam2-${tag}`)).family.id;

  // 3. Cross-family reads, direct table writes, and RPCs by C against Family 1 must fail/return 0
  assert.equal((await cC.listMembers(fam1)).length, 0, 'C must see 0 members of fam1');
  const directWrite = await fetch(`${URL}/rest/v1/babies`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: 'Bearer ' + tokC, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: crypto.randomUUID(), family_id: fam1, name: 'CrossFamHack' }),
  });
  assert.ok(directWrite.status === 401 || directWrite.status === 403, `Direct write must be blocked, got ${directWrite.status}`);
  await assert.rejects(cC.createSyncTransports(fam1).pullTransport({ familyId: fam1, cursor: null, limit: 20 }));

  // 4. Invitation brute force & reuse rejected
  for (let i = 0; i < 3; i++) {
    await assert.rejects(cB.acceptInvitation(`bad-token-${tag}-${i}`));
  }
  const inv = await cA.createInvitation(fam1, emails.b, 'caregiver');
  await cB.acceptInvitation(inv.inviteToken);
  await assert.rejects(cB.acceptInvitation(inv.inviteToken), 'Reusing accepted invitation must fail');

  // 5. Revoked caregiver with still-valid JWT blocked from pulling Family 1
  await cA.revokeMembership(fam1, sB.user.id);
  await assert.rejects(cB.createSyncTransports(fam1).pullTransport({ familyId: fam1, cursor: null, limit: 20 }), 'Revoked caregiver with valid JWT must be blocked');

  console.log('PASS local Supabase 127.0.0.1:54321 signed-in GoTrue + PostgREST security audit (5/5)');
} finally {
  // Clean up ONLY the synthetic users created in this run
  for (const uid of createdUserIds) {
    await admin(`/auth/v1/admin/users/${uid}`, 'DELETE').catch(() => {});
  }
  for (const email of Object.values(emails)) {
    await fetch(`${URL}/rest/v1/beta_allowlist?email=eq.${encodeURIComponent(email)}`, {
      method: 'DELETE',
      headers: { apikey: SRV, Authorization: 'Bearer ' + SRV },
    }).catch(() => {});
  }
}
