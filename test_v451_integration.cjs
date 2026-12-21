'use strict';
const assert = require('node:assert/strict');
const Persistence = require('./src/v44/persistence/localAdapter.js');
const IncrementalSync = require('./src/v44/sync/incrementalSync.js');
const SupabaseCloud = require('./src/v44/cloud/supabaseAdapter.js');

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  await test('Durable enqueueAndPersist rolls back in-memory outbox if storage write fails', async () => {
    const failingStore = {
      async readMeta() { return null; },
      async writeMeta() { throw new Error('QuotaExceededError'); },
    };
    const sync = IncrementalSync.createIncrementalSyncEngine({ persistence: failingStore, namespace: 'local' });
    await assert.rejects(
      () => sync.enqueueAndPersist({ collection: 'care_records', recordId: 'r1', action: 'upsert', payload: { ml: 100 }, idempotencyKey: 'k-fail' }),
      /QuotaExceededError/
    );
    assert.equal(sync.getSnapshot().pendingOutboxCount, 0, 'Failed durable write must not leave ghost op in outbox');
  });

  await test('Strict namespace isolation by account & family + explicit local transfer gate', async () => {
    const store = Persistence.createMemoryAdapter();
    const localSync = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: 'local' });
    await localSync.enqueueAndPersist({
      collection: 'care_records',
      recordId: 'local-1',
      action: 'upsert',
      payload: { summary: 'Local feed' },
      idempotencyKey: 'local-op-1',
    });

    const famASync = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: 'acct:u1:fam:famA' });
    await famASync.hydrate();
    assert.equal(famASync.getSnapshot().pendingOutboxCount, 0, 'Local-only records must NEVER auto-transfer into Family A');

    const famBSync = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: 'acct:u1:fam:famB' });
    await famBSync.hydrate();
    assert.equal(famBSync.getSnapshot().pendingOutboxCount, 0, 'Family B must stay isolated from Family A');

    // Explicit transfer gate refuses without authorized: true
    const cloud = SupabaseCloud.createSupabaseCloudAdapter({ persistence: store });
    await assert.rejects(
      () => cloud.authorizeLocalTransferToFamily({
        baby: { id: 'b-local', name: 'Local Baby', birth: '2026-11-01T08:00' },
        entries: [{ id: 'local-1', babyId: 'b-local', type: 'feed', at: '2026-12-10T08:00:00Z', summary: 'Toma · 90 ml' }],
        targetSyncEngine: famASync,
        authorized: false,
      }),
      /Explicit user authorization/
    );
    assert.equal(famASync.getSnapshot().pendingOutboxCount, 0);

    // Authorized transfer enqueues durably ONLY into Family A, leaving Family B untouched
    const res = await cloud.authorizeLocalTransferToFamily({
      baby: { id: 'b-local', name: 'Local Baby', birth: '2026-11-01T08:00' },
      entries: [{ id: 'local-1', babyId: 'b-local', type: 'feed', at: '2026-12-10T08:00:00Z', summary: 'Toma · 90 ml' }],
      targetSyncEngine: famASync,
      authorized: true,
    });
    assert.equal(res.queued, 2);
    assert.equal(famASync.getSnapshot().pendingOutboxCount, 2);
    assert.equal(famBSync.getSnapshot().pendingOutboxCount, 0);
  });

  await test('Auth lifecycle: email confirmation, 401 token refresh, password recovery, selected family restore & sign-out', async () => {
    const store = Persistence.createMemoryAdapter();
    let tokenExpired = true;
    let updatedPassword = null;

    const mockFetch = async (url, init) => {
      const authHeader = init.headers?.Authorization || '';
      if (url.endsWith('/auth/v1/signup')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ user: { id: 'u1', email: 'a@example.test' } }) };
      }
      if (url.endsWith('/auth/v1/token?grant_type=password')) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: 'expired-tok', refresh_token: 'ref-1', user: { id: 'u1', email: 'a@example.test', email_confirmed_at: '2026-12-10T00:00:00Z' } }) };
      }
      if (url.endsWith('/auth/v1/token?grant_type=refresh_token')) {
        tokenExpired = false;
        return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: 'fresh-tok', refresh_token: 'ref-2', user: { id: 'u1', email: 'a@example.test', email_confirmed_at: '2026-12-10T00:00:00Z' } }) };
      }
      if (url.includes('/rest/v1/family_memberships')) {
        if (tokenExpired && authHeader === 'Bearer expired-tok') {
          return { ok: false, status: 401, text: async () => JSON.stringify({ message: 'JWT expired' }) };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify([{ family_id: 'fam-1', role: 'owner', families: { id: 'fam-1', name: 'Fam A' } }]) };
      }
      if (url.endsWith('/auth/v1/user') && init.method === 'PUT') {
        updatedPassword = JSON.parse(init.body).password;
        return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'u1' }) };
      }
      if (url.endsWith('/auth/v1/user') && init.method === 'GET') {
        return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'u1', email: 'a@example.test', email_confirmed_at: '2026-12-10T00:00:00Z' }) };
      }
      if (url.endsWith('/auth/v1/logout')) {
        return { ok: true, status: 200, text: async () => '' };
      }
      return { ok: false, status: 404, text: async () => '{}' };
    };

    const cloud = SupabaseCloud.createSupabaseCloudAdapter({
      url: 'https://demo.supabase.co',
      anonKey: 'public-anon',
      fetch: mockFetch,
      persistence: store,
    });

    // 1. Signup requiring email confirmation
    const signUpRes = await cloud.signUp('a@example.test', 'password-123');
    assert.equal(signUpRes.needsEmailConfirmation, true);

    // 2. Sign in + automatic 401 token refresh
    await cloud.signInWithPassword('a@example.test', 'password-123');
    const fams = await cloud.listMyFamilies();
    assert.equal(fams.length, 1);
    assert.equal(cloud.getSession().access_token, 'fresh-tok');

    // 3. Persist explicitly selected family and restore after restart
    await cloud.setSelectedFamily('fam-1');
    const cloudRestarted = SupabaseCloud.createSupabaseCloudAdapter({
      url: 'https://demo.supabase.co',
      anonKey: 'public-anon',
      fetch: mockFetch,
      persistence: store,
    });
    const restored = await cloudRestarted.restoreSession();
    assert.equal(restored.access_token, 'fresh-tok');
    assert.equal(await cloudRestarted.getSelectedFamily(), 'fam-1');

    // 4. Password recovery redirect + updatePassword
    const redir = await cloudRestarted.consumeAuthRedirectFromUrl('#access_token=rec-tok&refresh_token=rec-ref&type=recovery');
    assert.equal(redir.type, 'recovery');
    await cloudRestarted.updatePassword('new-strong-pass-456');
    assert.equal(updatedPassword, 'new-strong-pass-456');

    // 5. Sign out clears session
    await cloudRestarted.signOut();
    assert.equal(cloudRestarted.getSession(), null);
  });

  await test('Synthetic two-caregiver integration smoke test (offline save -> auto-sync -> invite -> pull -> round-trip)', async () => {
    // In-memory shared synthetic cloud backend enforcing per-family events & SHA-256 invites
    const db = { seq: 0, families: new Map(), invites: new Map(), events: [] };

    function makeMockFetchForUser(userId, email) {
      return async (url, init) => {
        const body = init.body ? JSON.parse(init.body) : {};
        if (url.endsWith('/auth/v1/token?grant_type=password')) {
          return { ok: true, status: 200, text: async () => JSON.stringify({ access_token: `tok-${userId}`, refresh_token: `ref-${userId}`, user: { id: userId, email, email_confirmed_at: '2026-12-10T00:00:00Z' } }) };
        }
        if (url.endsWith('/rest/v1/rpc/nurture_create_family')) {
          const famId = 'fam-smoke-1';
          db.families.set(famId, { id: famId, name: body.p_name, members: new Set([userId]) });
          return { ok: true, status: 200, text: async () => JSON.stringify({ family: { id: famId, name: body.p_name }, membership: { role: 'owner' } }) };
        }
        if (url.endsWith('/rest/v1/rpc/nurture_create_invitation')) {
          db.invites.set(body.p_token_hash, { familyId: body.p_family_id, email: body.p_invited_email, used: false });
          return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'inv-smoke-1', role: body.p_role }) };
        }
        if (url.endsWith('/rest/v1/rpc/nurture_accept_invitation')) {
          const inv = db.invites.get(body.p_token_hash);
          if (!inv || inv.used || inv.email !== email) {
            return { ok: false, status: 403, text: async () => JSON.stringify({ message: 'Forbidden invitation' }) };
          }
          inv.used = true;
          db.families.get(inv.familyId).members.add(userId);
          return { ok: true, status: 200, text: async () => JSON.stringify({ family_id: inv.familyId, membership: { role: 'caregiver' } }) };
        }
        if (url.endsWith('/rest/v1/rpc/nurture_push_sync_op')) {
          if (!db.families.get(body.p_family_id)?.members.has(userId)) {
            return { ok: false, status: 403, text: async () => JSON.stringify({ message: 'Forbidden' }) };
          }
          const seq = ++db.seq;
          const rev = (body.p_expected_revision || 0) + 1;
          db.events.push({
            seq,
            family_id: body.p_family_id,
            collection: body.p_collection,
            record_id: body.p_record_id,
            record_revision: rev,
            deleted_at: body.p_deleted_at || null,
            payload: body.p_payload,
          });
          return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, revision: rev, seq, record: body.p_payload }) };
        }
        if (url.endsWith('/rest/v1/rpc/nurture_pull_sync_events')) {
          if (!db.families.get(body.p_family_id)?.members.has(userId)) {
            return { ok: false, status: 403, text: async () => JSON.stringify({ message: 'Forbidden' }) };
          }
          const evs = db.events.filter((e) => e.family_id === body.p_family_id && e.seq > (body.p_since_seq || 0));
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
              events: evs,
              next_cursor: evs.length ? evs[evs.length - 1].seq : (body.p_since_seq || 0),
              has_more: false,
            }),
          };
        }
        return { ok: false, status: 404, text: async () => '{}' };
      };
    }

    // Caregiver A signs in, creates family, logs baby + feed, syncs, and invites Caregiver B
    const storeA = Persistence.createMemoryAdapter();
    const cloudA = SupabaseCloud.createSupabaseCloudAdapter({
      url: 'https://demo.supabase.co', anonKey: 'pub', fetch: makeMockFetchForUser('cg-a', 'a@example.test'), persistence: storeA,
    });
    await cloudA.signInWithPassword('a@example.test', 'pass-a');
    const fam = await cloudA.createFamily('Família Smoke');
    const syncA = IncrementalSync.createIncrementalSyncEngine({ persistence: storeA, namespace: `acct:cg-a:fam:${fam.family.id}` });
    await syncA.enqueueAndPersist({ collection: 'babies', recordId: 'baby-1', action: 'upsert', payload: { name: 'Bebé Smoke' }, idempotencyKey: 'a-baby-1' });
    await syncA.enqueueAndPersist({ collection: 'care_records', recordId: 'feed-1', action: 'upsert', payload: { baby_id: 'baby-1', record_type: 'feed', recorded_at_raw: '2026-12-10T08:00:00Z', payload: { ml: 110 } }, idempotencyKey: 'a-feed-1' });

    const autoA = cloudA.attachAutoSync(syncA, fam.family.id, { intervalMs: 60000, syncImmediately: false });
    await autoA.syncOnce();
    assert.equal(syncA.getSnapshot().pendingOutboxCount, 0);

    const { inviteToken } = await cloudA.createInvitation(fam.family.id, 'b@example.test', 'caregiver', 24);

    // Caregiver B signs in, accepts invite, syncs, sees Caregiver A's baby & feed, and logs feed-2
    const storeB = Persistence.createMemoryAdapter();
    const cloudB = SupabaseCloud.createSupabaseCloudAdapter({
      url: 'https://demo.supabase.co', anonKey: 'pub', fetch: makeMockFetchForUser('cg-b', 'b@example.test'), persistence: storeB,
    });
    await cloudB.signInWithPassword('b@example.test', 'pass-b');
    const joined = await cloudB.acceptInvitation(inviteToken);
    const syncB = IncrementalSync.createIncrementalSyncEngine({ persistence: storeB, namespace: `acct:cg-b:fam:${joined.family_id}` });
    const autoB = cloudB.attachAutoSync(syncB, joined.family_id, { intervalMs: 60000, syncImmediately: false });
    await autoB.syncOnce();

    assert.equal(syncB.getActiveRecords('babies').length, 1);
    assert.equal(syncB.getActiveRecords('babies')[0].payload.name, 'Bebé Smoke');
    assert.equal(syncB.getActiveRecords('care_records').length, 1);

    await syncB.enqueueAndPersist({ collection: 'care_records', recordId: 'feed-2', action: 'upsert', payload: { baby_id: 'baby-1', record_type: 'feed', recorded_at_raw: '2026-12-10T11:00:00Z', payload: { ml: 125 } }, idempotencyKey: 'b-feed-2' });
    await autoB.syncOnce();

    // Caregiver A syncs again and receives Caregiver B's feed-2
    await autoA.syncOnce();
    assert.equal(syncA.getActiveRecords('care_records').length, 2);

    autoA.stop();
    autoB.stop();
  });

  console.log(`\nAll ${passed} V4.5.1 integration gate tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
