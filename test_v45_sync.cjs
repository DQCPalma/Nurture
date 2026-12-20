'use strict';
const assert = require('node:assert/strict');
const Persistence = require('./src/v44/persistence/localAdapter.js');
const IncrementalSync = require('./src/v44/sync/incrementalSync.js');
const SupabaseCloud = require('./src/v44/cloud/supabaseAdapter.js');
const LegacyMigration = require('./src/v44/migration/legacyMigration.js');

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  await test('Offline outbox persists across restarts and preserves ops enqueued mid-sync', async () => {
    const store = Persistence.createMemoryAdapter();
    const sync1 = IncrementalSync.createIncrementalSyncEngine({ persistence: store, simulated: true });
    sync1.enqueue({ collection: 'care_records', recordId: 'r1', action: 'upsert', payload: { ml: 90 }, idempotencyKey: 'op-1' });
    await sync1.persist();

    // Simulate reload into a fresh engine instance
    const sync2 = IncrementalSync.createIncrementalSyncEngine({ persistence: store, simulated: true });
    await sync2.hydrate();
    assert.equal(sync2.getSnapshot().pendingOutboxCount, 1);

    // Enqueue r2 WHILE r1 is mid-flight during flushOutbox
    let seq = 10;
    const flushRes = await sync2.flushOutbox(async (op) => {
      if (op.idempotencyKey === 'op-1') {
        sync2.enqueue({ collection: 'care_records', recordId: 'r2', action: 'upsert', payload: { ml: 110 }, idempotencyKey: 'op-2' });
      }
      return { ok: true, revision: 1, seq: ++seq, record: op.payload };
    });

    assert.equal(flushRes.acknowledged, 1);
    assert.equal(sync2.getSnapshot().pendingOutboxCount, 1, 'Mid-sync enqueued op-2 must be preserved');
    // Push acknowledgement must NEVER advance pullCursor
    assert.equal(sync2.getSnapshot().pullCursor, 0, 'Push ack must stay separate from pullCursor');
  });

  await test('Device clear preserves pending writes and suppresses legacy wipe tombstones', async () => {
    const persistence = Persistence.createMemoryAdapter();
    const options = { persistence, namespace: 'acct:synthetic:fam:synthetic' };
    const sync = IncrementalSync.createIncrementalSyncEngine(options);
    const remote = new Map([['other-caregiver', { ml: 100 }]]);
    await sync.pullAll(async () => ({
      events: [{ seq: 1, collection: 'care_records', record_id: 'other-caregiver', record_revision: 1, payload: { ml: 100 } }],
      next_cursor: 1,
      has_more: false,
    }));
    await sync.mutateAndEnqueue({ collection: 'care_records', recordId: 'other-caregiver', action: 'delete',
      deletedAt: '2026-01-01T00:00:00Z', idempotencyKey: 'wipe-legacy' });
    await sync.mutateAndEnqueue({ collection: 'care_records', recordId: 'pending', action: 'upsert',
      payload: { ml: 120 }, idempotencyKey: 'pending-write' });
    await sync.clearLocalRecords();
    const fresh = IncrementalSync.createIncrementalSyncEngine(options);
    await fresh.hydrate();
    assert.equal(fresh.getSnapshot().activeRecordCount, 0);
    assert.equal(fresh.getSnapshot().tombstoneCount, 0);
    assert.equal(fresh.getSnapshot().pendingOutboxCount, 2);
    const result = await fresh.flushOutbox(async (op) => {
      assert.equal(op.action, 'upsert');
      remote.set(op.recordId, op.payload);
      return { ok: true, revision: 1 };
    });
    assert.equal(result.acknowledged, 1);
    assert.equal(result.remaining, 1);
    assert.deepEqual(remote.get('other-caregiver'), { ml: 100 });
    assert.deepEqual(remote.get('pending'), { ml: 120 });
  });

  await test('Paginated pull advances cursor across pages without missing records', async () => {
    const store = Persistence.createMemoryAdapter();
    const sync = IncrementalSync.createIncrementalSyncEngine({ persistence: store, simulated: true });
    const serverEvents = [
      { seq: 1, collection: 'babies', record_id: 'b1', record_revision: 1, payload: { name: 'Baby 1' } },
      { seq: 2, collection: 'care_records', record_id: 'r1', record_revision: 2, payload: { ml: 100 } },
      { seq: 3, collection: 'growth_measurements', record_id: 'g1', record_revision: 3, payload: { weight_g: 4900 } },
      { seq: 4, collection: 'appointments', record_id: 'a1', record_revision: 4, payload: { title: 'Checkup' } },
      { seq: 5, collection: 'observations', record_id: 'o1', record_revision: 5, payload: { note: 'Calm' } },
    ];

    const res = await sync.pullAll(async (sinceSeq, limit) => {
      const slice = serverEvents.filter((e) => e.seq > sinceSeq).slice(0, limit + 1);
      const page = slice.slice(0, limit);
      return {
        events: page,
        next_cursor: page.length ? page[page.length - 1].seq : sinceSeq,
        has_more: slice.length > limit,
      };
    }, 2);

    assert.equal(res.pages, 3);
    assert.equal(res.applied, 5);
    assert.equal(res.pullCursor, 5);
    assert.equal(sync.getActiveRecords().length, 5);
  });

  await test('Conflicting concurrent edits move to conflict queue instead of silently overwriting', async () => {
    const store = Persistence.createMemoryAdapter();
    const sync = IncrementalSync.createIncrementalSyncEngine({ persistence: store, simulated: true });
    sync.applyRemoteEvents([
      { seq: 1, collection: 'care_records', record_id: 'r1', record_revision: 2, payload: { ml: 100 } },
    ], 1);

    sync.enqueue({ collection: 'care_records', recordId: 'r1', action: 'upsert', payload: { ml: 140 }, idempotencyKey: 'op-conflict' });
    const res = await sync.flushOutbox(async (op) => {
      assert.equal(op.expectedRevision, 2);
      return { ok: false, conflict: true, reason: 'revision_mismatch', server_revision: 3, server_record: { ml: 120 } };
    });

    assert.equal(res.conflicts, 1);
    assert.equal(sync.getSnapshot().pendingOutboxCount, 0);
    assert.equal(sync.getConflicts().length, 1);
    assert.equal(sync.getConflicts()[0].serverRevision, 3);
  });

  await test('Ambiguous legacy import is blocked until explicitly resolved', async () => {
    const ambiguousBackup = {
      version: 1,
      active: 'b1',
      theme: 'light',
      babies: [
        { id: 'b1', name: 'Bebé Demo', birth: '2026-10-01T08:00' },
        { id: 'b2', name: 'Bebé Demo', birth: '2026-10-01T08:05:00Z' },
      ],
      entries: [
        { id: 'e1', baby: 'b1', type: 'feed', at: '2026-12-08T08:00', ml: 100 },
        { id: 'e1', baby: 'orphan_baby', type: 'feed', at: '2026-12-08T09:00:00Z', ml: 90 },
      ],
      measures: [],
      appointments: [],
      observations: [],
      sleepTimers: {},
    };

    const blockedPreview = await LegacyMigration.previewLegacyMigration(ambiguousBackup);
    assert.equal(blockedPreview.requiresResolution, true);
    assert.equal(blockedPreview.canMigrate, false);
    await assert.rejects(
      () => LegacyMigration.executeAuthorizedMigration(blockedPreview, { authorized: true, uploader: async () => ({}) }),
      /Ambiguous legacy import blocked/
    );

    const resolvedPreview = await LegacyMigration.previewLegacyMigration(ambiguousBackup, {
      defaultTimezone: 'Europe/Lisbon',
      resolutions: {
        confirmDefaultTimezone: true,
        confirmDistinctDuplicateBabies: true,
        allowProvisionalIds: true,
        allowOrphanBabyRefs: true,
      },
    });
    assert.equal(resolvedPreview.requiresResolution, false);
    assert.equal(resolvedPreview.canMigrate, true);
    const uploaded = await LegacyMigration.executeAuthorizedMigration(resolvedPreview, {
      authorized: true,
      uploader: async (plan) => ({ babies: plan.babies.length, entries: plan.entries.length }),
    });
    assert.equal(uploaded.uploaded, true);
    assert.equal(uploaded.result.babies, 2);
    assert.equal(uploaded.result.entries, 2);
  });

  await test('Supabase adapter rejects service_role key and runs onboarding + invite + sync smoke flow', async () => {
    const fakeServiceJwt = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.sig';
    assert.throws(
      () => SupabaseCloud.createSupabaseCloudAdapter({ url: 'https://x.supabase.co', anonKey: fakeServiceJwt }),
      /SECURITY: service_role/
    );
    assert.throws(
      () => SupabaseCloud.createSupabaseCloudAdapter({ url: 'https://x.supabase.co', anonKey: 'pub', serviceRoleKey: 'secret' }),
      /SECURITY: serviceRoleKey/
    );

    // Local-only mode works without config
    const localOnly = SupabaseCloud.createSupabaseCloudAdapter({});
    assert.equal(localOnly.isConfigured(), false);
    assert.equal(localOnly.mode, 'local-only');

    // Mock Supabase HTTP endpoints for onboarding + invite + sync smoke test
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
      if (url.endsWith('/auth/v1/signup')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: 'tok-1', refresh_token: 'ref-1', user: { id: 'u1' } }) };
      }
      if (url.endsWith('/rest/v1/rpc/nurture_create_family')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ family: { id: 'fam-1', name: 'Família Demo' }, membership: { role: 'owner' } }) };
      }
      if (url.endsWith('/rest/v1/rpc/nurture_create_invitation')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'inv-1', role: 'caregiver' }) };
      }
      if (url.endsWith('/rest/v1/rpc/nurture_push_sync_op')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, revision: 1, seq: 1, record: { ml: 120 } }) };
      }
      if (url.endsWith('/rest/v1/rpc/nurture_pull_sync_events')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            events: [
              { seq: 1, collection: 'care_records', record_id: 'rec-1', record_revision: 1, payload: { ml: 120 } },
              { seq: 2, collection: 'care_records', record_id: 'rec-2', record_revision: 2, payload: { ml: 95 } },
            ],
            next_cursor: 2,
            has_more: false,
          }),
        };
      }
      return { ok: false, status: 404, text: async () => JSON.stringify({ message: 'Not found' }) };
    };

    const store = Persistence.createMemoryAdapter();
    const cloud = SupabaseCloud.createSupabaseCloudAdapter({
      url: 'https://demo.supabase.co',
      anonKey: 'public-anon-key-demo',
      fetch: mockFetch,
      persistence: store,
    });
    await cloud.signUp('parent@example.test', 'strong-pass-123');
    const fam = await cloud.createFamily('Família Demo');
    assert.equal(fam.membership.role, 'owner');

    const { inviteToken } = await cloud.createInvitation(fam.family.id, 'partner@example.test', 'caregiver', 48);
    assert.ok(inviteToken.length >= 32);
    // Verify plaintext inviteToken was NOT sent to server (only SHA-256 token_hash)
    const invCall = calls.find((c) => c.url.endsWith('/nurture_create_invitation'));
    assert.notEqual(invCall.body.p_token_hash, inviteToken);
    assert.equal(invCall.body.p_token_hash.length, 64);

    const sync = IncrementalSync.createIncrementalSyncEngine({ persistence: store });
    sync.enqueue({ collection: 'care_records', recordId: 'rec-1', action: 'upsert', payload: { ml: 120 }, idempotencyKey: 'op-smoke-1' });
    const transports = cloud.createSyncTransports(fam.family.id);
    const pushRes = await sync.flushOutbox(transports.pushTransport);
    const pullRes = await sync.pullAll(transports.pullTransport);
    assert.equal(pushRes.acknowledged, 1);
    assert.equal(pullRes.applied, 1);
    assert.equal(sync.getActiveRecords('care_records').length, 2);
    assert.equal(sync.getSnapshot().pullCursor, 2);
  });

  console.log(`\nAll ${passed} V4.5 Zero Setup Cloud tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
