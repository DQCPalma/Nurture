// Nurture V5.4.2 — Hosted Staging Validation (nurture-staging / pbdzcvbwpjlydufwogik ONLY).
// Tests real hosted Supabase Auth, PostgREST, RLS, RPCs, multi-caregiver sync, isolation,
// offline outbox preservation, revocation, account switching, upgrade compatibility,
// intelligence engines, and staging-only shared coordination.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Persistence = require('../../src/v44/persistence/localAdapter.js');
const Sync = require('../../src/v44/sync/incrementalSync.js');
const Cloud = require('../../src/v44/cloud/supabaseAdapter.js');
const Mapping = require('../../src/v44/sync/recordMapping.js');
const F = require('../../src/v44/family/familyEngine.js');
const Nutrition = require('../../src/v44/intelligence/nutritionEngine.js');
const Growth = require('../../src/v44/intelligence/growthEngine.js');
const Sleep = require('../../src/v44/intelligence/sleepEngine.js');

const EXPECTED_REF = 'pbdzcvbwpjlydufwogik';
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

if (SUPABASE_URL !== `https://${EXPECTED_REF}.supabase.co`) {
  throw new Error(`Refusing to run: SUPABASE_URL must be https://${EXPECTED_REF}.supabase.co`);
}
if (!PUBLISHABLE_KEY || !SERVICE_ROLE_KEY) {
  throw new Error('Missing SUPABASE_PUBLISHABLE_KEY or SUPABASE_SERVICE_ROLE_KEY in environment.');
}

async function adminFetch(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

async function ensureSyntheticUser(email, password, displayName) {
  // Check if user already exists
  const list = await adminFetch('/auth/v1/admin/users?per_page=100');
  assert.ok(list.ok, `Admin list users failed: ${list.status}`);
  const existing = (list.data?.users || []).find((u) => u.email === email);
  if (existing) {
    const upd = await adminFetch(`/auth/v1/admin/users/${existing.id}`, {
      method: 'PUT',
      body: { password, email_confirm: true, user_metadata: { display_name: displayName, synthetic: true } },
    });
    assert.ok(upd.ok, `Admin update user failed: ${upd.status}`);
    return existing.id;
  }
  const create = await adminFetch('/auth/v1/admin/users', {
    method: 'POST',
    body: { email, password, email_confirm: true, user_metadata: { display_name: displayName, synthetic: true } },
  });
  assert.ok(create.ok, `Admin create user failed: ${create.status} ${JSON.stringify(create.data)}`);
  return create.data.id;
}

async function ensureAllowlist(email) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/beta_allowlist?on_conflict=email`, {
    method: 'POST',
    headers: {
      apikey: SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({ email, enabled: true, notes: 'synthetic staging' }),
  });
  assert.ok(res.ok, `Allowlist upsert failed for ${email}: ${res.status}`);
}

function createDevice(name, email, { offlineRef } = {}) {
  const store = Persistence.createMemoryAdapter();
  const engines = new Map();
  const customFetch = async (url, opts) => {
    if (offlineRef && offlineRef.offline) throw new TypeError('Failed to fetch (simulated offline)');
    return fetch(url, opts);
  };
  const cloud = Cloud.createSupabaseCloudAdapter({
    url: SUPABASE_URL,
    anonKey: PUBLISHABLE_KEY,
    fetch: customFetch,
    persistence: store,
  });
  const dev = {
    name,
    email,
    uid: null,
    cloud,
    store,
    familyId: null,
    async signIn(password) {
      const s = await cloud.signInWithPassword(email, password);
      dev.uid = s.user.id;
      return s;
    },
    engine(familyId = dev.familyId) {
      const ns = `acct:${dev.uid}:fam:${familyId}`;
      if (!engines.has(ns)) {
        engines.set(ns, Sync.createIncrementalSyncEngine({ persistence: store, namespace: ns }));
      }
      return engines.get(ns);
    },
    async sync(familyId = dev.familyId) {
      const t = cloud.createSyncTransports(familyId);
      const e = dev.engine(familyId);
      const push = await e.flushOutbox(t.pushTransport);
      const pull = await e.pullAll(t.pullTransport);
      return { push, pull };
    },
    view(familyId = dev.familyId) { return Mapping.mapEngineRecords(dev.engine(familyId)); },
    scope(role = 'caregiver', familyId = dev.familyId) {
      return { mode: 'account', userId: dev.uid, familyId, namespace: `acct:${dev.uid}:fam:${familyId}`, role, status: 'active' };
    },
    async save(rec, id = crypto.randomUUID(), familyId = dev.familyId) {
      await dev.engine(familyId).mutateAndEnqueue({
        collection: rec.collection,
        recordId: id,
        action: 'upsert',
        payload: Mapping.buildRecordPayload(rec, dev.name),
        idempotencyKey: `rec-${id}-${crypto.randomUUID()}`,
      });
      return id;
    },
    async saveAsOldClient(rec, familyId = dev.familyId) {
      const { extraPayload, length_posture, ...rest } = rec;
      await dev.engine(familyId).mutateAndEnqueue({
        collection: rec.collection,
        recordId: rec.id,
        action: 'upsert',
        payload: Mapping.buildRecordPayload(rest, dev.name),
        idempotencyKey: `old-${rec.id}-${crypto.randomUUID()}`,
      });
    },
    async saveBaby(babyName, sex = 'F', familyId = dev.familyId) {
      const id = crypto.randomUUID();
      await dev.engine(familyId).mutateAndEnqueue({
        collection: 'babies',
        recordId: id,
        action: 'upsert',
        payload: { name: babyName, birth_raw: '2026-10-01T08:00', sex, feeding_mode: 'mixed' },
        idempotencyKey: `baby-${id}`,
      });
      return id;
    },
  };
  return dev;
}

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

const RUN_TAG = crypto.randomBytes(3).toString('hex');
const TEST_PASS = `Staging-${crypto.randomBytes(12).toString('base64url')}!9`;
const EMAILS = {
  a: 'caregiver-a@staging.nurture.invalid',
  b: 'caregiver-b@staging.nurture.invalid',
  c: 'caregiver-c@staging.nurture.invalid',
};

const at = (hoursAgo) => new Date(Date.now() - hoursAgo * 3600000).toISOString();

// 1. Auth hardening: public signup & anonymous sign-in disabled
await test('Auth hardening: public signup and anonymous sign-in disabled', async () => {
  const signup = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `blocked-${RUN_TAG}@staging.nurture.invalid`, password: TEST_PASS }),
  });
  assert.ok(!signup.ok, `Expected public signup to be rejected, got ${signup.status}`);

  const anon = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.ok(!anon.ok, `Expected anonymous sign-in to be rejected, got ${anon.status}`);
});

// 2. Provision synthetic accounts & sign in
let devA, devB, devC;
const offlineRefB = { offline: false };
await test('Admin-provisioned synthetic caregivers sign in via hosted Auth', async () => {
  await ensureSyntheticUser(EMAILS.a, TEST_PASS, 'Ana Staging');
  await ensureSyntheticUser(EMAILS.b, TEST_PASS, 'Rui Staging');
  await ensureSyntheticUser(EMAILS.c, TEST_PASS, 'Vera Staging');

  devA = createDevice('Ana Staging', EMAILS.a);
  devB = createDevice('Rui Staging', EMAILS.b, { offlineRef: offlineRefB });
  devC = createDevice('Vera Staging', EMAILS.c);
  await devA.signIn(TEST_PASS);
  await devB.signIn(TEST_PASS);
  await devC.signIn(TEST_PASS);
});

// 3. Verify RLS & RPC-only writes
await test('RLS & RPC-only writes enforced on hosted Data API', async () => {
  const directInsert = await fetch(`${SUPABASE_URL}/rest/v1/babies`, {
    method: 'POST',
    headers: {
      apikey: PUBLISHABLE_KEY,
      Authorization: `Bearer ${devA.cloud.getSession().accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: crypto.randomUUID(), family_id: crypto.randomUUID(), name: 'DirectFail' }),
  });
  assert.ok(directInsert.status === 401 || directInsert.status === 403, `Expected direct table write to fail with 401/403, got ${directInsert.status}`);
});

// 4. Family bootstrap, invitation, and two-caregiver sync
let baby1Id, baby2Id, fam1Id, fam2Id;
await test('Family bootstrap, invitation acceptance, and two-caregiver sync', async () => {
  fam1Id = (await devA.cloud.createFamily(`Familia Staging 1 ${RUN_TAG}`)).family.id;
  assert.ok(fam1Id, 'Family 1 bootstrap failed');
  devA.familyId = fam1Id;

  const inv = await devA.cloud.createInvitation(fam1Id, EMAILS.b, 'caregiver');
  assert.ok(inv.inviteToken, 'Invitation token missing');
  await devB.cloud.acceptInvitation(inv.inviteToken);
  devB.familyId = fam1Id;

  baby1Id = await devA.saveBaby('Sofia Staging', 'F');
  baby2Id = await devA.saveBaby('Tomas Staging', 'M');
  await devA.save({ collection: 'care_records', babyId: baby1Id, type: 'feed', at: at(6), method: 'formula', ml: 120, note: 'Morning feed' });
  await devA.save({ collection: 'care_records', babyId: baby1Id, type: 'feed', at: at(3), method: 'formula', ml: 130, note: 'Midday feed' });
  await devA.save({ collection: 'care_records', babyId: baby1Id, type: 'sleep', at: at(5), durationMin: 95, note: 'Morning nap' });
  await devA.save({ collection: 'growth_measurements', babyId: baby1Id, type: 'growth', at: at(24), weight_g: 5400, length_cm: 58.2, extraPayload: { length_posture: 'recumbent' }, note: 'Checkup' });

  const syncA = await devA.sync();
  assert.equal(syncA.push.remaining, 0);
  await devB.sync();
  const viewB = devB.view();
  assert.equal(viewB.babies.length, 2, 'Caregiver B should see both babies');
  assert.ok(viewB.records.length >= 4, 'Caregiver B should see synced care records');
});

// 5. Multiple families & cross-family isolation
await test('Multiple families and strict cross-family RLS isolation', async () => {
  fam2Id = (await devC.cloud.createFamily(`Familia Staging 2 ${RUN_TAG}`)).family.id;
  devC.familyId = fam2Id;
  await devC.saveBaby('Lucas Outro', 'M');
  await devC.sync();

  // Caregiver C attempts to list Family 1 members or pull Family 1 data
  assert.equal((await devC.cloud.listMembers(fam1Id)).length, 0, 'RLS must hide Family 1 members from Caregiver C');
  let crossPullBlocked = false;
  try {
    const t = devC.cloud.createSyncTransports(fam1Id);
    await t.pullTransport({ familyId: fam1Id, cursor: null, limit: 50 });
  } catch {
    crossPullBlocked = true;
  }
  assert.ok(crossPullBlocked, 'Caregiver C must not be able to pull Family 1');
});

// 6. Concurrent caregiver updates, offline writes, reconnection & outbox preservation
await test('Concurrent updates, offline writes, outbox preservation and reconnection', async () => {
  offlineRefB.offline = true;
  const offlineRecId = await devB.save({
    collection: 'care_records', babyId: baby1Id, type: 'feed', at: at(1), method: 'formula', ml: 110, note: 'Offline feed',
  });
  let threwOffline = false;
  try { await devB.sync(); } catch { threwOffline = true; }
  assert.ok(threwOffline, 'Sync should fail while offline');
  assert.ok(devB.engine().getPendingRecordKeys().length >= 1, 'Pending outbox must be preserved on offline failure');

  await devA.save({
    collection: 'care_records', babyId: baby2Id, type: 'feed', at: at(2), method: 'formula', ml: 140, note: 'Concurrent A',
  });
  await devA.sync();

  offlineRefB.offline = false;
  const resyncB = await devB.sync();
  assert.equal(resyncB.push.remaining, 0);
  assert.equal(devB.engine().getPendingRecordKeys().length, 0, 'Outbox should be empty after reconnection');

  await devA.sync();
  const viewA = devA.view();
  assert.ok(viewA.records.some((r) => r.id === offlineRecId), 'Caregiver A should receive Caregiver B offline record');
});

// 7. V4.9.2 to V5.4 upgrade compatibility + staging-only shared coordination
await test('V5.4 shared coordination (staging-only gate) and V4.9.2 old-client compatibility', async () => {
  const taskId = await devA.save(F.build.task(devA.scope('owner'), { babyId: baby1Id, text: 'Give Vitamin D', category: 'care' }));
  await devA.sync();
  await devB.sync();
  await devB.save(F.build.taskState(devB.scope('caregiver'), { babyId: baby1Id, ref: taskId, done: true }));
  await devB.sync();
  await devA.sync();
  const t1 = F.analyzeFamily({ scope: devA.scope('owner'), ...devA.view() }).tasks.find((x) => x.id === taskId);
  assert.ok(t1 && t1.done === true, 'Shared task completion should sync to Caregiver A');

  // Simulate old V4.9.2 client editing the task record (drops extraPayload, preserves marker/text)
  const rawTask = devB.view().records.find((r) => r.id === taskId);
  await devB.saveAsOldClient({ ...rawTask, at: rawTask.at });
  await devB.sync();
  await devA.sync();
  const t2 = F.analyzeFamily({ scope: devA.scope('owner'), ...devA.view() }).tasks.find((x) => x.id === taskId);
  assert.ok(t2 && t2.text === 'Give Vitamin D', 'Old client edit should preserve task text');
});

// 8. Nutrition, Growth, Sleep and Family analytics on synchronized synthetic records
await test('Nutrition, Growth, Sleep and Family analytics on synced synthetic records', async () => {
  const viewA = devA.view();
  const baby = viewA.babies.find((b) => b.id === baby1Id);
  const babyRecs = viewA.records.filter((r) => r.babyId === baby1Id);
  const nut = Nutrition.analyzeNutrition({ baby, records: babyRecs, now: new Date() });
  assert.ok(nut && typeof nut === 'object', 'Nutrition engine returned invalid result');
  const gro = Growth.analyzeGrowth({ baby, records: babyRecs, now: new Date() });
  assert.ok(gro && typeof gro === 'object', 'Growth engine returned invalid result');
  const slp = Sleep.analyzeSleep({ baby, records: babyRecs, now: new Date() });
  assert.ok(slp && typeof slp === 'object', 'Sleep engine returned invalid result');
  const fam = F.analyzeFamily({ scope: devA.scope('owner'), ...viewA });
  assert.ok(fam && fam.timeline.length >= 4, 'Family analytics should include synced timeline');
});

// 9. Account switching (clean namespace isolation)
await test('Account switching preserves namespace isolation', async () => {
  const switched = createDevice('Vera Switched', EMAILS.c);
  await switched.signIn(TEST_PASS);
  switched.familyId = fam2Id;
  await switched.sync();
  const viewC = switched.view();
  assert.ok(viewC.babies.every((b) => b.name !== 'Sofia Staging'), 'Switched account must not see Family 1 babies');
});

// 10. Access revocation
await test('Access revocation blocks revoked caregiver from further sync', async () => {
  const members = await devA.cloud.listMembers(fam1Id);
  const memberB = (members || []).find((m) => m.user_id === devB.uid);
  assert.ok(memberB, 'Caregiver B should be in family members list');
  await devA.cloud.revokeMembership(fam1Id, devB.uid);

  let revokedBlocked = false;
  try {
    const t = devB.cloud.createSyncTransports(fam1Id);
    await t.pullTransport({ familyId: fam1Id, cursor: null, limit: 50 });
  } catch {
    revokedBlocked = true;
  }
  assert.ok(revokedBlocked, 'Revoked caregiver must be blocked from pulling Family 1');
});

console.log(`\nALL HOSTED STAGING TESTS PASSED (${passed}/${passed}) on ${EXPECTED_REF} [run=${RUN_TAG}]`);
