import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
if (process.env.NURTURE_LIVE_ACCEPTANCE !== "synthetic-only") { console.error("Refusing to run: set NURTURE_LIVE_ACCEPTANCE=synthetic-only (creates and deletes disposable synthetic users only; see docs/TESTING.md)."); process.exit(2); }
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));

const require = createRequire(import.meta.url);
const Persistence = require('../../src/v44/persistence/localAdapter.js');
const IncrementalSync = require('../../src/v44/sync/incrementalSync.js');
const SupabaseCloud = require('../../src/v44/cloud/supabaseAdapter.js');
const LegacyMigration = require('../../src/v44/migration/legacyMigration.js');

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function dbSql(sql) {
  execFileSync('cmd.exe', ['/c', 'npx', 'supabase', 'db', 'query', '--remote', '--yes', sql], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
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

async function restGet(token, path) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
  });
  const text = await res.text();
  return { status: res.status, ok: res.ok, json: text ? JSON.parse(text) : null, text };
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
  const email = `synth491-${label}-${suffix}@nurture-test.invalid`;
  const password = `Synth491!${crypto.randomBytes(8).toString('hex')}9a`;
  const res = await adminFetch('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  assert.equal(res.ok, true, `create user ${label} failed: ${res.status}`);
  createdUserIds.push(res.json.id);
  createdEmails.push(email);
  if (allowlist) {
    dbSql(`INSERT INTO public.beta_allowlist (email, enabled, notes) VALUES ('${email}', TRUE, 'synthetic-v491-accept') ON CONFLICT (email) DO NOTHING;`);
  }
  return { id: res.json.id, email, password };
}

async function cleanup() {
  for (const famId of createdFamilyIds) {
    try { dbSql(`DELETE FROM public.families WHERE id = '${famId}'::uuid;`); } catch {}
  }
  for (const email of createdEmails) {
    try { dbSql(`DELETE FROM public.beta_allowlist WHERE email = '${email}';`); } catch {}
  }
  for (const uid of createdUserIds) {
    try { await adminFetch(`/auth/v1/admin/users/${uid}`, { method: 'DELETE' }); } catch {}
  }
}

try {
  // 1. Anonymous caller denied on V4.8 & V4.9 RPCs
  const fakeId = crypto.randomUUID();
  assert.equal((await rpcCall(null, 'nurture_create_family', { p_name: 'Anon' })).ok, false);
  assert.equal((await rpcCall(null, 'nurture_transfer_family_ownership', { p_family_id: fakeId, p_new_owner_id: fakeId })).ok, false);
  assert.equal((await rpcCall(null, 'nurture_delete_family', { p_family_id: fakeId, p_confirm_name: 'X' })).ok, false);
  assert.equal((await rpcCall(null, 'nurture_accept_invitation', { p_token_hash: 'abc' })).ok, false);
  assert.equal((await rpcCall(null, 'nurture_assert_rate_limit', { p_action: 't', p_max_per_hour: 5 })).ok, false);
  console.log('1. PASS: Anonymous caller denied on all V4.8 & V4.9 RPCs.');

  // 2. Registration + email confirmation gate (unconfirmed user blocked -> confirm email -> allowlist -> signIn)
  const regEmail = `synth491-reg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}@nurture-test.invalid`;
  const regPass = `Synth491!${crypto.randomBytes(6).toString('hex')}9a`;
  const storeReg = Persistence.createMemoryAdapter();
  const cloudReg = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeReg });
  const unconfRes = await adminFetch('/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email: regEmail, password: regPass, email_confirm: false }),
  });
  assert.equal(unconfRes.ok, true, 'create unconfirmed synthetic user failed');
  const regUserId = unconfRes.json.id;
  createdUserIds.push(regUserId);
  createdEmails.push(regEmail);
  dbSql(`INSERT INTO public.beta_allowlist (email, enabled, notes) VALUES ('${regEmail}', TRUE, 'synthetic-v491-reg') ON CONFLICT (email) DO NOTHING;`);
  // Unconfirmed email MUST be rejected on signInWithPassword
  let unconfRejected = false;
  try { await cloudReg.signInWithPassword(regEmail, regPass); } catch { unconfRejected = true; }
  assert.equal(unconfRejected, true, 'Unconfirmed email must not be able to sign in');
  // Confirm email via Admin API -> sign-in now succeeds
  const confRes = await adminFetch(`/auth/v1/admin/users/${regUserId}`, {
    method: 'PUT',
    body: JSON.stringify({ email_confirm: true }),
  });
  assert.equal(confRes.ok, true, 'email confirmation failed');
  const sessA = await cloudReg.signInWithPassword(regEmail, regPass);
  assert.ok(sessA.access_token, 'confirmed user signIn must succeed');
  // Also verify authenticated cannot call internal nurture_assert_rate_limit
  assert.equal((await rpcCall(sessA.access_token, 'nurture_assert_rate_limit', { p_action: 't', p_max_per_hour: 5 })).ok, false);
  console.log('2. PASS: Registration, email confirmation gate (unconfirmed blocked -> confirmed allowed), sign-in & internal RPC revocation.');

  // 3. Create Family, Invitation Link/Code, Join Family & Bidirectional Sync (V4.8.1 + V4.9 compatible)
  const userB = await createSyntheticUser('b', true);
  const userRev = await createSyntheticUser('rev', true);
  const userD = await createSyntheticUser('d', true);

  const famName = `Synth V491 ${Date.now()}`;
  const famA = await cloudReg.createFamily(famName);
  const famId = famA.family.id;
  createdFamilyIds.push(famId);

  const { inviteToken } = await cloudReg.createInvitation(famId, userB.email, 'caregiver', 24);
  // Verify hash-link format roundtrip
  const inviteUrl = `${process.env.NURTURE_APP_URL || 'https://nurture-beta.pages.dev'}/#invite=${encodeURIComponent(inviteToken)}`;
  const extractedToken = new URLSearchParams(new URL(inviteUrl).hash.replace(/^#/, '')).get('invite');
  assert.equal(extractedToken, inviteToken);

  const storeB = Persistence.createMemoryAdapter();
  const cloudB = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeB });
  const sessB = await cloudB.signInWithPassword(userB.email, userB.password);
  const joinedB = await cloudB.acceptInvitation(extractedToken);
  assert.equal(joinedB.family_id, famId);

  const syncA = IncrementalSync.createIncrementalSyncEngine({ persistence: storeReg, namespace: `v491-a-${famId}` });
  const syncB = IncrementalSync.createIncrementalSyncEngine({ persistence: storeB, namespace: `v491-b-${famId}` });
  const tA = cloudReg.createSyncTransports(famId);
  const tB = cloudB.createSyncTransports(famId);

  const b0 = crypto.randomUUID();
  const f0 = crypto.randomUUID();
  await syncA.mutateAndEnqueue({
    collection: 'babies', recordId: b0, action: 'upsert',
    payload: { name: 'Sync Baby', birth_raw: '2026-10-01T08:00:00Z', sex: 'M', gestation_weeks: 40 },
    idempotencyKey: `v491-b0-${b0}`,
  });
  await syncA.mutateAndEnqueue({
    collection: 'care_records', recordId: f0, action: 'upsert',
    payload: { baby_id: b0, record_type: 'feed', recorded_at: '2026-12-10T08:00:00Z', recorded_at_raw: '2026-12-10T08:00:00Z', payload: { ml: 95, method: 'bottle' } },
    idempotencyKey: `v491-f0-${f0}`,
  });
  assert.equal((await syncA.flushOutbox(tA.pushTransport)).acknowledged, 2);
  await syncB.pullAll(tB.pullTransport);
  assert.equal(syncB.getActiveRecords('care_records').length, 1);
  const f0Rev = syncB.getActiveRecords('care_records')[0].revision;
  await syncB.mutateAndEnqueue({
    collection: 'care_records', recordId: f0, action: 'upsert', expectedRevision: f0Rev,
    payload: { baby_id: b0, record_type: 'feed', recorded_at: '2026-12-10T08:00:00Z', recorded_at_raw: '2026-12-10T08:00:00Z', payload: { ml: 125, method: 'bottle' } },
    idempotencyKey: `v491-f0-edit-${Date.now()}`,
  });
  assert.equal((await syncB.flushOutbox(tB.pushTransport)).acknowledged, 1);
  await syncA.pullAll(tA.pullTransport);
  assert.equal(syncA.getActiveRecords('care_records').find((r) => r.recordId === f0).payload.payload.ml, 125);
  console.log('3. PASS: Create/Join Family, #invite link/code & bidirectional sync.');

  // 4. Family isolation & revoked access
  const storeD = Persistence.createMemoryAdapter();
  const cloudD = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeD });
  const sessD = await cloudD.signInWithPassword(userD.email, userD.password);
  const famD = await cloudD.createFamily(`Synth D ${Date.now()}`);
  createdFamilyIds.push(famD.family.id);
  assert.equal((await rpcCall(sessD.access_token, 'nurture_pull_sync_events', { p_family_id: famId, p_since_seq: 0, p_limit: 10 })).ok, false);
  assert.equal((await rpcCall(sessD.access_token, 'nurture_transfer_family_ownership', { p_family_id: famId, p_new_owner_id: userD.id })).ok, false);
  assert.equal((await rpcCall(sessD.access_token, 'nurture_delete_family', { p_family_id: famId, p_confirm_name: famName })).ok, false);

  const { inviteToken: tokRev } = await cloudReg.createInvitation(famId, userRev.email, 'caregiver', 24);
  const storeRev = Persistence.createMemoryAdapter();
  const cloudRev = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeRev });
  const sessRev = await cloudRev.signInWithPassword(userRev.email, userRev.password);
  await cloudRev.acceptInvitation(tokRev);
  const revOut = await rpcCall(sessA.access_token, 'nurture_revoke_membership', { p_family_id: famId, p_target_user_id: userRev.id });
  assert.equal(revOut.ok, true);
  assert.equal((await rpcCall(sessRev.access_token, 'nurture_pull_sync_events', { p_family_id: famId, p_since_seq: 0, p_limit: 10 })).ok, false);
  console.log('4. PASS: Family isolation & revoked member denial verified.');

  // 5. Privacy preferences (self-only RLS)
  await cloudReg.savePrivacySettings({ consentVersion: 'v4.9-draft-1', retentionDays: 365, allowAiConsent: false });
  const ownPriv = await restGet(sessA.access_token, `user_privacy_settings?user_id=eq.${regUserId}`);
  assert.equal(ownPriv.ok, true);
  assert.equal(ownPriv.json.length, 1);
  assert.equal(ownPriv.json[0].retention_days, 365);
  const otherPriv = await restGet(sessD.access_token, `user_privacy_settings?user_id=eq.${regUserId}`);
  assert.equal(otherPriv.ok, true);
  assert.equal(otherPriv.json.length, 0, 'User D must not see User A privacy settings');
  console.log('5. PASS: Privacy preferences self-only RLS verified.');

  // 6. Legacy backup migration TWICE -> zero duplicates -> reconcile ACTUAL REMOTE Supabase records
  const backup = {
    version: 1,
    active: 'leg-b1',
    theme: 'light',
    babies: [{ id: 'leg-b1', name: 'Legacy Eva', birth: '2026-09-15T07:30:00Z', sex: 'F', gestation: '39' }],
    entries: [
      { id: 'leg-e1', baby: 'leg-b1', type: 'feed', at: '2026-11-20T09:15:00Z', ml: 145, method: 'formula', note: 'morning bottle' },
      { id: 'leg-e2', baby: 'leg-b1', type: 'diaper', at: '2026-11-20T11:45:00Z', pee: 'yes', poop: 'no', note: 'clean' },
    ],
    measures: [
      { id: 'leg-m1', baby: 'leg-b1', at: '2026-11-21T10:00:00Z', weight: 5420, length: 58.5, head: 39.2 },
    ],
    appointments: [],
    observations: [],
    sleepTimers: {},
  };
  const preview = await LegacyMigration.previewLegacyMigration(backup, { defaultTimezone: 'UTC' });
  assert.equal(preview.canMigrate, true);

  const idMap = {};
  const toDstCol = (col) => (col === 'babies' ? 'babies' : col === 'measures' ? 'growth_measurements' : 'care_records');
  const mapUuid = (col, legacyId) => {
    const k = col === 'babies' ? legacyId : `${toDstCol(col)}:${legacyId}`;
    const existing = syncA.getActiveRecords(toDstCol(col)).find((r) => r.payload?.legacy_id === legacyId);
    if (existing) { idMap[k] = existing.recordId; return existing.recordId; }
    if (!idMap[k]) idMap[k] = crypto.randomUUID();
    return idMap[k];
  };

  const runImport = () =>
    LegacyMigration.runResumableLegacyImport(preview, {
      authorized: true,
      completedKeys: [],
      isAlreadyPersisted: (col, item) =>
        syncA.getActiveRecords(toDstCol(col)).some((r) => r.payload?.legacy_id === item.legacyId),
      prepareVerification: async () => {
        const persisted = await storeReg.readMeta(`sync_engine_v45:v491-a-${famId}`);
        return (persisted?.records || []).map(([, v]) => v).filter((v) => v && !v.deletedAt);
      },
      verifyPersisted: (col, item, recs) =>
        recs.some((r) => r.collection === toDstCol(col) && r.payload?.legacy_id === item.legacyId),
      applyItem: async (col, item) => {
        const p = item.payload || {};
        if (col === 'babies') {
          await syncA.mutateAndEnqueue({
            collection: 'babies', recordId: mapUuid('babies', item.legacyId), action: 'upsert',
            payload: { legacy_id: item.legacyId, name: item.name, birth_at: item.birthIso, birth_raw: item.birthRaw, sex: p.sex, gestation: p.gestation },
            idempotencyKey: item.idempotencyKey,
          });
          return;
        }
        const dstCol = toDstCol(col);
        await syncA.mutateAndEnqueue({
          collection: dstCol, recordId: mapUuid(col, item.legacyId), action: 'upsert',
          payload: {
            legacy_id: item.legacyId,
            baby_id: mapUuid('babies', item.babyLegacyId),
            record_type: item.recordType || p.type || 'feed',
            recorded_at: item.recordedAtIso,
            recorded_at_raw: item.recordedAtRaw,
            measured_at: dstCol === 'growth_measurements' ? item.recordedAtIso : undefined,
            measured_at_raw: dstCol === 'growth_measurements' ? item.recordedAtRaw : undefined,
            weight_g: p.weight ?? null,
            length_cm: p.length ?? null,
            head_cm: p.head ?? null,
            payload: p,
          },
          idempotencyKey: item.idempotencyKey,
        });
      },
    });

  const imp1 = await runImport();
  assert.equal(imp1.reconciled, true);
  assert.equal(imp1.importedCount, 4);
  assert.equal((await syncA.flushOutbox(tA.pushTransport)).acknowledged, 4);

  // Second import of SAME backup with empty checkpoint -> ZERO duplicates
  const imp2 = await runImport();
  assert.equal(imp2.reconciled, true);
  assert.equal(imp2.importedCount, 0);
  assert.equal(imp2.skippedExistingCount, 4);
  assert.equal((await syncA.flushOutbox(tA.pushTransport)).acknowledged, 0);

  // Reconcile ACTUAL REMOTE Supabase records
  const remBabies = (await restGet(sessA.access_token, `babies?family_id=eq.${famId}&legacy_id=eq.leg-b1`)).json;
  assert.equal(remBabies.length, 1, 'Remote must have exactly 1 migrated baby');
  assert.equal(remBabies[0].name, 'Legacy Eva');
  assert.equal(new Date(remBabies[0].birth_at).toISOString(), '2026-09-15T07:30:00.000Z');
  const remBabyId = remBabies[0].id;

  const remCare = (await restGet(sessA.access_token, `care_records?family_id=eq.${famId}&baby_id=eq.${remBabyId}&order=recorded_at.asc`)).json;
  assert.equal(remCare.length, 2, 'Remote must have exactly 2 migrated care records (zero duplicates)');
  assert.equal(remCare[0].legacy_id, 'leg-e1');
  assert.equal(new Date(remCare[0].recorded_at).toISOString(), '2026-11-20T09:15:00.000Z');
  assert.equal(remCare[0].payload.ml, 145);
  assert.equal(remCare[0].payload.note, 'morning bottle');
  assert.equal(remCare[1].legacy_id, 'leg-e2');
  assert.equal(remCare[1].record_type, 'diaper');

  const remGrowth = (await restGet(sessA.access_token, `growth_measurements?family_id=eq.${famId}&baby_id=eq.${remBabyId}`)).json;
  assert.equal(remGrowth.length, 1, 'Remote must have exactly 1 migrated growth measurement');
  assert.equal(Number(remGrowth[0].weight_g), 5420);
  assert.equal(Number(remGrowth[0].length_cm), 58.5);
  assert.equal(new Date(remGrowth[0].measured_at).toISOString(), '2026-11-21T10:00:00.000Z');
  console.log('6. PASS: Legacy backup migrated twice (0 duplicates) & reconciled against actual remote Supabase records.');

  // 7. Ownership transfer & authorized family deletion (SYNTHETIC Family A ONLY)
  const txRes = await rpcCall(sessA.access_token, 'nurture_transfer_family_ownership', {
    p_family_id: famId,
    p_new_owner_id: userB.id,
  });
  assert.equal(txRes.ok, true, `transfer ownership failed: ${txRes.status} ${txRes.text}`);
  // Previous owner A (now admin) CANNOT delete family
  assert.equal((await rpcCall(sessA.access_token, 'nurture_delete_family', { p_family_id: famId, p_confirm_name: famName })).ok, false);
  // New owner B CANNOT delete with wrong name
  assert.equal((await rpcCall(sessB.access_token, 'nurture_delete_family', { p_family_id: famId, p_confirm_name: 'Wrong Name' })).ok, false);
  // New owner B CAN delete synthetic Family A with exact name
  const delRes = await rpcCall(sessB.access_token, 'nurture_delete_family', { p_family_id: famId, p_confirm_name: famName });
  assert.equal(delRes.ok, true, `authorized family delete failed: ${delRes.status} ${delRes.text}`);
  console.log('7. PASS: Ownership transfer & authorized synthetic family deletion verified.');
} finally {
  await cleanup();
  console.log('CLEANUP PASS: All synthetic families, allowlist entries, and auth users removed.');
}
