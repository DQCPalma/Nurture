'use strict';
const assert = require('node:assert/strict');
const Domain = require('./src/v44/domain/schema.js');
const Persistence = require('./src/v44/persistence/localAdapter.js');
const IncrementalSync = require('./src/v44/sync/incrementalSync.js');
const SupabaseCloud = require('./src/v44/cloud/supabaseAdapter.js');
const Intelligence = require('./www/intelligence.js');

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  await test('Atomic mutateAndEnqueue rolls back BOTH local record and outbox on storage failure', async () => {
    let failNext = true;
    const store = {
      data: new Map(),
      async readMeta(k) { return this.data.get(k) || null; },
      async writeMeta(k, v) {
        if (failNext) throw new Error('DiskFull');
        this.data.set(k, v);
      },
    };
    const sync = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: 'local' });

    await assert.rejects(
      () => sync.mutateAndEnqueue({
        collection: 'care_records',
        recordId: 'r-atomic',
        action: 'upsert',
        payload: { baby_id: 'b1', record_type: 'feed', payload: { ml: 110 } },
        idempotencyKey: 'op-atomic-1',
      }),
      /DiskFull/
    );
    assert.equal(sync.getActiveRecords('care_records').length, 0, 'Local record must roll back');
    assert.equal(sync.getSnapshot().pendingOutboxCount, 0, 'Outbox op must roll back');

    failNext = false;
    await sync.mutateAndEnqueue({
      collection: 'care_records',
      recordId: 'r-atomic',
      action: 'upsert',
      payload: { baby_id: 'b1', record_type: 'feed', payload: { ml: 110 } },
      idempotencyKey: 'op-atomic-1',
    });
    assert.equal(sync.getActiveRecords('care_records').length, 1);
    assert.equal(sync.getSnapshot().pendingOutboxCount, 1);
  });

  await test('Remote tombstone permanently removes deleted record from UI view (no resurrection after reload)', async () => {
    const store = Persistence.createMemoryAdapter();
    const sync1 = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: 'acct:u1:fam:f1' });
    await sync1.mutateAndEnqueue({
      collection: 'care_records',
      recordId: 'r-del',
      action: 'upsert',
      payload: { baby_id: 'b1', record_type: 'feed', payload: { ml: 95 } },
      idempotencyKey: 'op-create-del',
    });
    assert.equal(sync1.getActiveRecords('care_records').length, 1);

    // Remote tombstone arrives at revision 2
    sync1.applyRemoteEvents([
      { seq: 5, collection: 'care_records', record_id: 'r-del', record_revision: 2, deleted_at: '2026-12-10T02:00:00Z' },
    ], 5);
    await sync1.persist();
    assert.equal(sync1.getActiveRecords('care_records').length, 0, 'Tombstoned record must disappear from active records');
    assert.equal(sync1.getTombstones('care_records').length, 1);

    // Reload engine from persistence -> deleted record must NOT resurrect
    const sync2 = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: 'acct:u1:fam:f1' });
    await sync2.hydrate();
    assert.equal(sync2.getActiveRecords('care_records').length, 0);
    assert.equal(sync2.getTombstones('care_records').length, 1);
  });

  await test('listMyFamilies filters by authenticated user_id and deduplicates family options', async () => {
    let requestedUrl = '';
    const mockFetch = async (url) => {
      if (url.endsWith('/auth/v1/token?grant_type=password')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: 't1', refresh_token: 'r1', user: { id: 'user-42', email: 'u@example.test' } }) };
      }
      requestedUrl = url;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify([
          { family_id: 'fam-1', role: 'owner', families: { id: 'fam-1', name: 'Família A' } },
          { family_id: 'fam-1', role: 'owner', families: { id: 'fam-1', name: 'Família A' } },
          { family_id: 'fam-2', role: 'caregiver', families: { id: 'fam-2', name: 'Família B' } },
        ]),
      };
    };

    const cloud = SupabaseCloud.createSupabaseCloudAdapter({
      url: 'https://demo.supabase.co',
      anonKey: 'pub-key',
      fetch: mockFetch,
    });
    await cloud.signInWithPassword('u@example.test', 'pass-123');
    const list = await cloud.listMyFamilies();
    assert.ok(requestedUrl.includes('user_id=eq.user-42'), 'Must filter memberships by authenticated user_id');
    assert.equal(list.length, 2, 'Duplicate family_id entries must be deduplicated');
  });

  await test('validateCareRecordInput rejects invalid quantities, timestamps, and cross-baby ownership', async () => {
    const ok = Domain.validateCareRecordInput(
      { baby_id: 'b1', recorded_at: '2026-12-10T02:00:00Z', payload: { ml: 110 } },
      ['b1', 'b2']
    );
    assert.equal(ok.valid, true);

    const badQty = Domain.validateCareRecordInput(
      { baby_id: 'b1', recorded_at: '2026-12-10T02:00:00Z', payload: { ml: 5000, minutes: -10 } },
      ['b1']
    );
    assert.equal(badQty.valid, false);
    assert.ok(badQty.errors.length >= 2);

    const badOwner = Domain.validateCareRecordInput(
      { baby_id: 'foreign-baby', recorded_at: 'not-a-date', weight_g: 50 },
      ['b1']
    );
    assert.equal(badOwner.valid, false);
    assert.ok(badOwner.errors.length >= 3);
  });

  await test('Reused WHO growth reference module computes valid percentile without inventing data', async () => {
    assert.equal(typeof Intelligence.estimate, 'function');
    const res = Intelligence.estimate(
      { birth: '2026-10-01T08:00', sex: 'F', gestation: '39' },
      'weight',
      '2026-12-01T08:00',
      5100
    );
    assert.ok(res && typeof res.p === 'number' && res.p > 0 && res.p < 100);
    // Missing gestation must return null rather than fabricating a percentile
    assert.equal(Intelligence.estimate({ birth: '2026-10-01T08:00', sex: 'F', gestation: '' }, 'weight', '2026-12-01T08:00', 5100), null);
  });

  console.log(`\nAll ${passed} V4.6 UX & data-integrity tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
