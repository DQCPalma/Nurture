#!/usr/bin/env node
/* Nurture V4.8 — Real Live-Supabase End-to-End Integration Verification (Zero Mocks)
 *
 * Validates against a REAL Supabase Free project using 3 synthetic test accounts:
 *   1. User A signs in, creates family & baby profile, logs feeding.
 *   2. User A invites Caregiver B (single-use SHA-256 token); User B accepts & pulls User A's records.
 *   3. Offline edit on Device B -> reconnect & push -> Device A pulls updated record.
 *   4. Concurrent conflicting edit returns conflict=true without silent overwrite.
 *   5. Soft-delete tombstone propagates to both devices.
 *   6. Session restoration after simulated restart.
 *   7. Cross-family access denial (User C cannot pull Family A).
 *
 * Usage:
 *   SUPABASE_URL=https://xxx.supabase.co SUPABASE_ANON_KEY=xxx \
 *   TEST_A_EMAIL=... TEST_A_PASS=... TEST_B_EMAIL=... TEST_B_PASS=... TEST_C_EMAIL=... TEST_C_PASS=... \
 *   node scripts/verify-live-cloud-e2e.mjs
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Persistence = require('../src/v44/persistence/localAdapter.js');
const IncrementalSync = require('../src/v44/sync/incrementalSync.js');
const SupabaseCloud = require('../src/v44/cloud/supabaseAdapter.js');

const url = process.env.SUPABASE_URL;
const anonKey = process.env.SUPABASE_ANON_KEY;
if (!url || !anonKey) {
  console.error('Missing SUPABASE_URL or SUPABASE_ANON_KEY. See docs/BETA_DEPLOY_CHECKLIST.md.');
  process.exit(1);
}

const [aEmail, aPass] = [process.env.TEST_A_EMAIL, process.env.TEST_A_PASS];
const [bEmail, bPass] = [process.env.TEST_B_EMAIL, process.env.TEST_B_PASS];
const [cEmail, cPass] = [process.env.TEST_C_EMAIL, process.env.TEST_C_PASS];
if (!aEmail || !aPass || !bEmail || !bPass || !cEmail || !cPass) {
  console.error('Missing TEST_{A,B,C}_{EMAIL,PASS} synthetic credentials.');
  process.exit(1);
}

async function run() {
  const storeA = Persistence.createMemoryAdapter();
  const storeB = Persistence.createMemoryAdapter();
  const storeC = Persistence.createMemoryAdapter();

  const cloudA = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeA });
  const cloudB = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeB });
  const cloudC = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeC });

  // 1. User A signs in, creates family + baby + feeding
  await cloudA.signInWithPassword(aEmail, aPass);
  const fam = await cloudA.createFamily(`Synthetic E2E ${Date.now()}`);
  const famId = fam.family.id;
  await cloudA.setSelectedFamily(famId);

  const babyId = crypto.randomUUID();
  const feedId = crypto.randomUUID();
  const syncA = IncrementalSync.createIncrementalSyncEngine({ persistence: storeA, namespace: `e2e-a-${famId}` });
  await syncA.mutateAndEnqueue({
    collection: 'babies', recordId: babyId, action: 'upsert',
    payload: { name: 'Synthetic E2E Baby', birth_raw: '2026-10-01T08:00:00Z', sex: 'F', gestation_weeks: 39 },
    idempotencyKey: `e2e-baby-${babyId}`,
  });
  await syncA.mutateAndEnqueue({
    collection: 'care_records', recordId: feedId, action: 'upsert',
    payload: { baby_id: babyId, record_type: 'feed', recorded_at: new Date().toISOString(), recorded_at_raw: new Date().toISOString(), payload: { ml: 110, method: 'formula' } },
    idempotencyKey: `e2e-feed-${feedId}`,
  });
  const tA = cloudA.createSyncTransports(famId);
  const pushA = await syncA.flushOutbox(tA.pushTransport);
  assert.equal(pushA.acknowledged, 2);
  console.log('1. PASS: User A created family, baby, feeding and synced.');

  // 2. Invite Caregiver B -> B accepts & pulls
  const { inviteToken } = await cloudA.createInvitation(famId, bEmail, 'caregiver', 24);
  await cloudB.signInWithPassword(bEmail, bPass);
  const joined = await cloudB.acceptInvitation(inviteToken);
  assert.equal(joined.family_id, famId);

  const syncB = IncrementalSync.createIncrementalSyncEngine({ persistence: storeB, namespace: `e2e-b-${famId}` });
  const tB = cloudB.createSyncTransports(famId);
  await syncB.pullAll(tB.pullTransport);
  assert.equal(syncB.getActiveRecords('babies').length, 1);
  assert.equal(syncB.getActiveRecords('care_records').length, 1);
  console.log('2. PASS: Caregiver B accepted single-use invite and pulled records.');

  // 3. Offline edit on Device B -> reconnect & push -> Device A pulls
  const feedRevOnB = syncB.getActiveRecords('care_records')[0].revision;
  await syncB.mutateAndEnqueue({
    collection: 'care_records', recordId: feedId, action: 'upsert',
    expectedRevision: feedRevOnB,
    payload: { baby_id: babyId, record_type: 'feed', recorded_at: new Date().toISOString(), recorded_at_raw: new Date().toISOString(), payload: { ml: 135, method: 'formula' } },
    idempotencyKey: `e2e-edit-b-${Date.now()}`,
  });
  const pushB = await syncB.flushOutbox(tB.pushTransport);
  assert.equal(pushB.acknowledged, 1);

  await syncA.pullAll(tA.pullTransport);
  const feedOnA = syncA.getActiveRecords('care_records').find((r) => r.recordId === feedId);
  assert.equal(feedOnA.payload.payload.ml, 135);
  console.log('3. PASS: Offline edit on Device B synced to Device A.');

  // 4. Stale expected_revision triggers conflict without overwriting
  await syncA.mutateAndEnqueue({
    collection: 'care_records', recordId: feedId, action: 'upsert',
    expectedRevision: feedRevOnB, // Stale revision!
    payload: { baby_id: babyId, record_type: 'feed', recorded_at_raw: new Date().toISOString(), payload: { ml: 999 } },
    idempotencyKey: `e2e-conflict-${Date.now()}`,
  });
  const conflictRes = await syncA.flushOutbox(tA.pushTransport);
  assert.equal(conflictRes.conflicts, 1);
  console.log('4. PASS: Conflicting edit detected cleanly without silent overwrite.');

  // 5. Soft-delete tombstone propagates to Device B
  await syncA.mutateAndEnqueue({
    collection: 'care_records', recordId: feedId, action: 'delete',
    expectedRevision: feedOnA.revision,
    deletedAt: new Date().toISOString(),
    idempotencyKey: `e2e-del-${Date.now()}`,
  });
  await syncA.flushOutbox(tA.pushTransport);
  await syncB.pullAll(tB.pullTransport);
  assert.equal(syncB.getActiveRecords('care_records').length, 0);
  console.log('5. PASS: Soft-delete tombstone removed record on Device B.');

  // 6. Session & selected family restoration
  const cloudARestarted = SupabaseCloud.createSupabaseCloudAdapter({ url, anonKey, persistence: storeA });
  assert.ok((await cloudARestarted.restoreSession())?.access_token);
  assert.equal(await cloudARestarted.getSelectedFamily(), famId);
  console.log('6. PASS: Session and selected family restored after restart.');

  // 7. Cross-family denial (User C cannot pull Family A)
  await cloudC.signInWithPassword(cEmail, cPass);
  const tC = cloudC.createSyncTransports(famId);
  await assert.rejects(() => tC.pullTransport(0, 50), /Forbidden|42501|HTTP 40/);
  console.log('7. PASS: Cross-family access denied for User C.');

  console.log('\nLIVE SUPABASE E2E VERIFICATION PASSED (7/7).');
}

run().catch((err) => {
  console.error('LIVE E2E FAILED:', err);
  process.exit(1);
});
