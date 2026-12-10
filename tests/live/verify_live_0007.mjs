import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
if (process.env.NURTURE_LIVE_ACCEPTANCE !== "synthetic-only") { console.error("Refusing to run: set NURTURE_LIVE_ACCEPTANCE=synthetic-only (creates and deletes disposable synthetic users only; see docs/TESTING.md)."); process.exit(2); }
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

function dbSql(sql) {
  execFileSync('cmd.exe', ['/c', 'npx', 'supabase', 'db', 'query', '--remote', '--yes', sql], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

const require = createRequire(import.meta.url);
const Persistence = require('../../src/v44/persistence/localAdapter.js');
const IncrementalSync = require('../../src/v44/sync/incrementalSync.js');
const SupabaseCloud = require('../../src/v44/cloud/supabaseAdapter.js');

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) {
  console.error('Missing env vars');
  process.exit(1);
}

async function adminFetch(path, opts = {}) {
  const res = await fetch(`${url}${path}`, {
    ...opts,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, ok: res.ok, json, text };
}

async function rpcCall(token, fn, body = {}) {
  const headers = { apikey: anonKey, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, ok: res.ok, json, text };
}

const createdUserIds = [];
const createdEmails = [];
const createdFamilyIds = [];

async function createSyntheticUser(label, allowlist) {
  const suffix = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const email = `synth-${label}-${suffix}@nurture-test.invalid`;
  const password = `Synth!${crypto.randomBytes(8).toString('hex')}9a`;
  const res = await adminFetch('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  assert.equal(res.ok, true, `create user ${label} failed: ${res.status}`);
  createdUserIds.push(res.json.id);
  createdEmails.push(email);
  if (allowlist) {
    dbSql(`INSERT INTO public.beta_allowlist (email, enabled, notes) VALUES ('${email}', TRUE, 'synthetic-p0-gate') ON CONFLICT (email) DO NOTHING;`);
  }
  return { id: res.json.id, email, password };
}

async function cleanup() {
  for (const famId of createdFamilyIds) {
    dbSql(`DELETE FROM public.families WHERE id = '${famId}'::uuid;`);
  }
  for (const email of createdEmails) {
    dbSql(`DELETE FROM public.beta_allowlist WHERE email = '${email}';`);
  }
  for (const uid of createdUserIds) {
    await adminFetch(`/auth/v1/admin/users/${uid}`, { method: 'DELETE' });
  }
}

try {
  // 1. Anonymous caller checks (no JWT)
  const fakeFamId = crypto.randomUUID();
  const anonCreate = await rpcCall(null, 'nurture_create_family', { p_name: 'Anon Fam' });
  assert.equal(anonCreate.ok, false, 'anon must not call nurture_create_family');
  const anonPull = await rpcCall(null, 'nurture_pull_sync_events', { p_family_id: fakeFamId, p_since_seq: 0, p_limit: 10 });
  assert.equal(anonPull.ok, false, 'anon must not call nurture_pull_sync_events');
  const anonPush = await rpcCall(null, 'nurture_push_sync_op', {
    p_family_id: fakeFamId, p_collection: 'babies', p_record_id: crypto.randomUUID(),
    p_action: 'upsert', p_payload: { name: 'X' }, p_idempotency_key: 'anon-1',
  });
  assert.equal(anonPush.ok, false, 'anon must not call nurture_push_sync_op');
  const anonObs = await rpcCall(null, 'nurture_upsert_care_record', {});
  assert.equal(anonObs.status, 404, 'obsolete nurture_upsert_care_record must be dropped (404)');
  console.log('TEST 1 PASS: Anonymous callers denied on all RPCs and obsolete RPCs dropped.');

  // 2. Create synthetic users: A (owner, allowlisted), B (caregiver, allowlisted), C (non-allowlisted), D (allowlisted non-member)
  const userA = await createSyntheticUser('a', true);
  const userB = await createSyntheticUser('b', true);
  const userC = await createSyntheticUser('c', false);
  const userD = await createSyntheticUser('d', true);

  const storeA = Persistence.createMemoryAdapter();
  const storeB = Persistence.createMemoryAdapter();
  const storeC = Persistence.createMemoryAdapter();
  const storeD = Persistence.createMemoryAdapter();
  const cloudA = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeA });
  const cloudB = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeB });
  const cloudC = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeC });
  const cloudD = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeD });

  // 3. Legitimate family flow: A creates family + baby + feed; invites B; B accepts, pulls, edits, pushes; A pulls
  const sessA = await cloudA.signInWithPassword(userA.email, userA.password);
  const fam = await cloudA.createFamily(`Synth P0 ${Date.now()}`);
  const famId = fam.family.id;
  createdFamilyIds.push(famId);
  const babyId = crypto.randomUUID();
  const feedId = crypto.randomUUID();
  const syncA = IncrementalSync.createIncrementalSyncEngine({ persistence: storeA, namespace: `p0-a-${famId}` });
  await syncA.mutateAndEnqueue({
    collection: 'babies', recordId: babyId, action: 'upsert',
    payload: { name: 'Synth Baby', birth_raw: '2026-10-01T08:00:00Z', sex: 'F', gestation_weeks: 39 },
    idempotencyKey: `p0-baby-${babyId}`,
  });
  await syncA.mutateAndEnqueue({
    collection: 'care_records', recordId: feedId, action: 'upsert',
    payload: { baby_id: babyId, record_type: 'feed', recorded_at: new Date().toISOString(), recorded_at_raw: new Date().toISOString(), payload: { ml: 120, method: 'formula' } },
    idempotencyKey: `p0-feed-${feedId}`,
  });
  const tA = cloudA.createSyncTransports(famId);
  const pushA = await syncA.flushOutbox(tA.pushTransport);
  assert.equal(pushA.acknowledged, 2);

  const { inviteToken } = await cloudA.createInvitation(famId, userB.email, 'caregiver', 24);
  const sessB = await cloudB.signInWithPassword(userB.email, userB.password);
  const joined = await cloudB.acceptInvitation(inviteToken);
  assert.equal(joined.family_id, famId);
  const syncB = IncrementalSync.createIncrementalSyncEngine({ persistence: storeB, namespace: `p0-b-${famId}` });
  const tB = cloudB.createSyncTransports(famId);
  await syncB.pullAll(tB.pullTransport);
  assert.equal(syncB.getActiveRecords('babies').length, 1);
  assert.equal(syncB.getActiveRecords('care_records').length, 1);

  const feedRevB = syncB.getActiveRecords('care_records')[0].revision;
  await syncB.mutateAndEnqueue({
    collection: 'care_records', recordId: feedId, action: 'upsert', expectedRevision: feedRevB,
    payload: { baby_id: babyId, record_type: 'feed', recorded_at: new Date().toISOString(), recorded_at_raw: new Date().toISOString(), payload: { ml: 140, method: 'formula' } },
    idempotencyKey: `p0-edit-b-${Date.now()}`,
  });
  const pushB = await syncB.flushOutbox(tB.pushTransport);
  assert.equal(pushB.acknowledged, 1);
  await syncA.pullAll(tA.pullTransport);
  assert.equal(syncA.getActiveRecords('care_records').find((r) => r.recordId === feedId).payload.payload.ml, 140);
  console.log('TEST 2 PASS: Legitimate family create, invite, accept, bidirectional sync works.');

  // 4. Non-allowlisted User C denied everywhere
  const sessC = await cloudC.signInWithPassword(userC.email, userC.password);
  const tokC = sessC.access_token;
  assert.ok(tokC, 'tokC must exist');
  assert.equal((await rpcCall(tokC, 'nurture_create_family', { p_name: 'C Fam' })).ok, false, 'C create_family must fail');
  assert.equal((await rpcCall(tokC, 'nurture_pull_sync_events', { p_family_id: famId, p_since_seq: 0, p_limit: 10 })).ok, false, 'C pull must fail');
  assert.equal((await rpcCall(tokC, 'nurture_push_sync_op', {
    p_family_id: famId, p_collection: 'babies', p_record_id: crypto.randomUUID(),
    p_action: 'upsert', p_payload: { name: 'Injected' }, p_idempotency_key: 'c-1',
  })).ok, false, 'C push must fail');
  assert.equal((await rpcCall(tokC, 'nurture_create_invitation', {
    p_family_id: famId, p_email: 'x@example.invalid', p_role: 'caregiver', p_token_hash: 'h1', p_expires_at: new Date(Date.now() + 3600000).toISOString(),
  })).ok, false, 'C invite must fail');
  console.log('TEST 3 PASS: Non-allowlisted authenticated user C denied on all RPCs.');

  // 5. Allowlisted non-member User D (even as owner of another family) denied on Family A
  const sessD = await cloudD.signInWithPassword(userD.email, userD.password);
  const famD = await cloudD.createFamily(`Synth D ${Date.now()}`);
  createdFamilyIds.push(famD.family.id);
  const tokD = sessD.access_token;
  assert.ok(tokD, 'tokD must exist');
  assert.equal((await rpcCall(tokD, 'nurture_pull_sync_events', { p_family_id: famId, p_since_seq: 0, p_limit: 10 })).ok, false, 'D pull Fam A must fail');
  assert.equal((await rpcCall(tokD, 'nurture_push_sync_op', {
    p_family_id: famId, p_collection: 'babies', p_record_id: crypto.randomUUID(),
    p_action: 'upsert', p_payload: { name: 'CrossFam' }, p_idempotency_key: 'd-1',
  })).ok, false, 'D push Fam A must fail');
  assert.equal((await rpcCall(tokD, 'nurture_create_invitation', {
    p_family_id: famId, p_email: 'x@example.invalid', p_role: 'caregiver', p_token_hash: 'h2', p_expires_at: new Date(Date.now() + 3600000).toISOString(),
  })).ok, false, 'D invite Fam A must fail');
  assert.equal((await rpcCall(tokD, 'nurture_revoke_membership', { p_family_id: famId, p_target_user_id: userB.id })).ok, false, 'D revoke in Fam A must fail');
  console.log('TEST 4 PASS: Allowlisted non-member User D denied cross-family read/write/invite/revoke.');

  // 6. Owner A revokes Caregiver B -> revoked B denied all access
  const tokA = sessA.access_token;
  assert.ok(tokA, 'tokA must exist');
  const revRes = await rpcCall(tokA, 'nurture_revoke_membership', { p_family_id: famId, p_target_user_id: userB.id });
  assert.equal(revRes.ok, true, `Owner A revoke B failed: ${revRes.status} ${revRes.text}`);
  const tokB = sessB.access_token;
  assert.ok(tokB, 'tokB must exist');
  assert.equal((await rpcCall(tokB, 'nurture_pull_sync_events', { p_family_id: famId, p_since_seq: 0, p_limit: 10 })).ok, false, 'Revoked B pull must fail');
  assert.equal((await rpcCall(tokB, 'nurture_push_sync_op', {
    p_family_id: famId, p_collection: 'care_records', p_record_id: feedId,
    p_action: 'upsert', p_payload: { baby_id: babyId, record_type: 'feed', recorded_at_raw: new Date().toISOString(), payload: { ml: 999 } }, p_idempotency_key: 'b-rev-1',
  })).ok, false, 'Revoked B push must fail');
  assert.equal((await rpcCall(tokB, 'nurture_create_invitation', {
    p_family_id: famId, p_email: 'x@example.invalid', p_role: 'caregiver', p_token_hash: 'h3', p_expires_at: new Date(Date.now() + 3600000).toISOString(),
  })).ok, false, 'Revoked B invite must fail');
  console.log('TEST 5 PASS: Revoked Caregiver B denied pull, push, and invite.');
} finally {
  await cleanup();
  console.log('CLEANUP PASS: All synthetic families, allowlist entries, and auth users removed.');
}
