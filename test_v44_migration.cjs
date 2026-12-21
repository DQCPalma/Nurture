'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const FCVault = require('./www/vault42.js');
const LegacyMigration = require('./src/v44/migration/legacyMigration.js');
const IncrementalSync = require('./src/v44/sync/incrementalSync.js');
const Persistence = require('./src/v44/persistence/localAdapter.js');
const Auth = require('./src/v44/auth/authBoundary.js');

function makeSyntheticLegacy() {
  return {
    version: 1,
    active: 'b_1',
    theme: 'dark',
    babies: [
      { id: 'b_1', name: 'Bebé Teste', birth: '2026-10-01T08:00', sex: 'M', gestation: '40', feeding: 'mixed', interval: 180, clinical: 'Plano A', customField: 'keep-me' },
      { id: 'b_2', name: 'Bebé Teste', birth: '2026-10-01T08:05:00Z', sex: 'F', gestation: '39', feeding: 'breast', interval: 180 },
    ],
    entries: [
      { id: 'e_1', baby: 'b_1', type: 'feed', at: '2026-12-08T08:00', method: 'formula', ml: 120, extraNote: 'preserved' },
      { id: 'e_2', baby: 'b_1', type: 'feed', at: '2026-12-08T08:00', method: 'expressed', ml: 40 },
      { id: 'e_3', baby: 'b_1', type: 'diaper', at: '2026-12-08T09:00:00Z', pee: 'yes', poo: 'no' },
      { id: 'e_4', baby: 'b_1', type: 'sleep', at: '2026-12-08T10:00:00Z', minutes: 75 },
      { id: 'e_5', baby: 'b_1', type: 'health', at: '2026-12-08T11:00:00Z', title: 'Febre', temperature: 37.8 },
      { id: 'e_6', baby: 'b_1', type: 'food', at: '2026-12-08T12:00:00Z', note: 'Papa' },
      { id: 'e_7', baby: 'b_1', type: 'memory', at: '2026-12-08T13:00:00Z', note: 'Sorriso' },
      { id: 'e_7', baby: 'b_1', type: 'feed', at: '2026-12-08T14:00:00Z', ml: 90 }, // Duplicate ID
      { id: '', baby: 'b_2', type: 'feed', at: 'not-a-date', ml: 80 }, // Invalid ID + invalid timestamp
    ],
    measures: [
      { id: 'm_1', baby: 'b_1', at: '2026-12-07T10:00', weight: 5100, length: 57, head: 38.5, note: 'OK' },
    ],
    appointments: [
      { id: 'a_1', baby: 'b_1', at: '2026-12-20T09:30:00Z', title: 'Vacina', kind: 'vaccine', early: 15 },
    ],
    observations: [
      { id: 'o_1', baby: 'b_1', at: '2026-12-08T18:00:00Z', note: 'Dormiu bem' },
    ],
    sleepTimers: { b_1: { startedAt: '2026-12-08T21:00:00Z' } },
  };
}

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  await test('Legacy preview preserves all categories, payloads, and leaves input untouched', async () => {
    const original = makeSyntheticLegacy();
    const snapshotBefore = JSON.stringify(original);

    const preview = await LegacyMigration.previewLegacyMigration(original);

    assert.equal(JSON.stringify(original), snapshotBefore, 'Original backup was mutated');
    assert.equal(preview.ok, true);
    assert.equal(preview.requiresResolution, true, 'Ambiguous backup must require explicit resolution');
    assert.equal(preview.canMigrate, false, 'Ambiguous backup must block upload until resolved');
    assert.equal(preview.authorizedToUpload, false);
    assert.equal(preview.counts.babies, 2, 'Babies sharing name must NOT be merged');
    assert.equal(preview.counts.entries, 9, 'Shared-timestamp and duplicate-ID records must NOT be discarded');
    assert.equal(preview.counts.measures, 1);
    assert.equal(preview.counts.appointments, 1);
    assert.equal(preview.counts.observations, 1);
    assert.equal(preview.counts.sleepTimers, 1);
    assert.deepEqual(preview.counts.entriesByType, { feed: 4, diaper: 1, sleep: 1, health: 1, food: 1, memory: 1 });
    assert.equal(preview.plan.babies[0].payload.customField, 'keep-me');
    assert.equal(preview.plan.entries[0].payload.extraNote, 'preserved');
  });

  await test('Flags duplicate baby names, shared timestamps, missing TZ, invalid/duplicate IDs', async () => {
    const preview = await LegacyMigration.previewLegacyMigration(makeSyntheticLegacy());
    const codes = new Set(preview.warnings.map((w) => w.code));
    assert.ok(codes.has('DUPLICATE_BABY_NAME_NOT_MERGED'));
    assert.ok(codes.has('SHARED_TIMESTAMP_PRESERVED'));
    assert.ok(codes.has('MISSING_TIMEZONE'));
    assert.ok(codes.has('AMBIGUOUS_OR_MISSING_TZ'));
    assert.ok(codes.has('DUPLICATE_ID'));
    assert.ok(codes.has('INVALID_ID'));
    assert.ok(codes.has('INVALID_TIMESTAMP'));
  });

  await test('Encrypted FCVault backup compatibility (round-trip)', async () => {
    const original = makeSyntheticLegacy();
    const pass = 'synthetic-test-passphrase-1234';
    const sealed = await FCVault.seal(original, pass);
    assert.equal(LegacyMigration.isEncryptedEnvelope(sealed), true);

    await assert.rejects(
      () => LegacyMigration.previewLegacyMigration(sealed, { vault: FCVault }),
      /Password is required/
    );

    const preview = await LegacyMigration.previewLegacyMigration(sealed, { password: pass, vault: FCVault });
    assert.equal(preview.encrypted, true);
    assert.equal(preview.sourceFormat, 'francisco-encrypted-v1');
    assert.equal(preview.counts.babies, 2);
    assert.equal(preview.counts.entries, 9);
  });

  await test('Blocks upload without explicit authorization', async () => {
    const preview = await LegacyMigration.previewLegacyMigration(makeSyntheticLegacy(), {
      defaultTimezone: 'Europe/Lisbon',
      resolutions: {
        confirmDefaultTimezone: true,
        confirmDistinctDuplicateBabies: true,
        allowProvisionalIds: true,
        allowInvalidTimestamps: true,
      },
    });
    assert.equal(preview.canMigrate, true);
    let called = false;
    await assert.rejects(
      () => LegacyMigration.executeAuthorizedMigration(preview, { authorized: false, uploader: async () => { called = true; } }),
      /Explicit user authorization/
    );
    assert.equal(called, false);

    const res = await LegacyMigration.executeAuthorizedMigration(preview, {
      authorized: true,
      uploader: async (plan) => ({ count: plan.entries.length }),
    });
    assert.equal(res.uploaded, true);
    assert.equal(res.result.count, 9);
  });

  await test('Incremental sync idempotency, revisions, and deletion tombstones', async () => {
    const sync = IncrementalSync.createIncrementalSyncEngine({ simulated: true });
    const op1 = sync.enqueue({ collection: 'care_records', recordId: 'r1', action: 'upsert', payload: { ml: 100 }, idempotencyKey: 'k1' });
    const opDup = sync.enqueue({ collection: 'care_records', recordId: 'r1', action: 'upsert', payload: { ml: 100 }, idempotencyKey: 'k1' });
    assert.equal(op1.enqueued, true);
    assert.equal(opDup.enqueued, false);
    assert.equal(opDup.duplicate, true);

    const res1 = sync.applyRemoteBatch({
      latestRevision: 5,
      changes: [{ collection: 'care_records', recordId: 'r1', revision: 5, payload: { ml: 100 } }],
    });
    assert.equal(res1.applied, 1);
    assert.equal(sync.getActiveRecords('care_records').length, 1);

    // Stale revision must be ignored
    const resStale = sync.applyRemoteBatch({
      latestRevision: 5,
      changes: [{ collection: 'care_records', recordId: 'r1', revision: 4, payload: { ml: 50 } }],
    });
    assert.equal(resStale.skippedStale, 1);

    // Tombstone at higher revision removes from active and records tombstone
    const resTomb = sync.applyRemoteBatch({
      latestRevision: 6,
      changes: [{ collection: 'care_records', recordId: 'r1', revision: 6, deletedAt: '2026-12-09T12:00:00Z' }],
    });
    assert.equal(resTomb.tombstoned, 1);
    assert.equal(sync.getActiveRecords('care_records').length, 0);
    assert.equal(sync.getTombstones('care_records').length, 1);
  });

  await test('Persistence memory adapter & simulated Zero-Setup auth boundaries', async () => {
    const store = Persistence.createMemoryAdapter({ version: 1, babies: [] });
    const s = await store.readState();
    assert.equal(s.version, 1);
    await store.writeMeta('rev', 12);
    assert.equal(await store.readMeta('rev'), 12);

    const auth = Auth.createSimulatedZeroSetupAuth();
    assert.equal(auth.isSimulated, true);
    await auth.signInWithMagicLink('demo@example.test');
    const fam = await auth.createFamily('Família Teste');
    assert.equal(fam.role, 'owner');
    await auth.signOut();
    assert.equal(auth.getSession(), null);
  });

  await test('SQL migrations static security audit (RLS + FORCE RLS + anti-escalation)', async () => {
    const schemaSql = fs.readFileSync(path.join(__dirname, 'supabase/migrations/202612090001_v44_foundation_schema.sql'), 'utf8');
    const rlsSql = fs.readFileSync(path.join(__dirname, 'supabase/migrations/202612090002_v44_rls_policies.sql'), 'utf8');
    const syncSql = fs.readFileSync(path.join(__dirname, 'supabase/migrations/202612090003_v44_incremental_sync.sql'), 'utf8');
    const testSql = fs.readFileSync(path.join(__dirname, 'supabase/tests/rls_and_sync_test.sql'), 'utf8');

    const tables = [
      'profiles', 'families', 'family_memberships', 'caregiver_invitations',
      'babies', 'care_records', 'growth_measurements', 'appointments',
      'observations', 'sync_metadata',
    ];
    for (const t of tables) {
      assert.ok(schemaSql.includes(`CREATE TABLE IF NOT EXISTS public.${t}`), `Missing table ${t}`);
      assert.ok(rlsSql.includes(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`), `Missing ENABLE RLS on ${t}`);
      assert.ok(rlsSql.includes(`ALTER TABLE public.${t} FORCE ROW LEVEL SECURITY;`), `Missing FORCE RLS on ${t}`);
    }
    assert.ok(rlsSql.includes('nurture_guard_membership_escalation'), 'Missing anti-escalation trigger');
    assert.ok(schemaSql.includes('nurture_assert_baby_same_family'), 'Missing cross-family baby integrity trigger');
    assert.ok(syncSql.includes('nurture_pull_changes') && syncSql.includes('nurture_upsert_care_record'), 'Missing incremental sync RPCs');
    assert.ok(testSql.includes('ROLLBACK;'), 'RLS SQL test must rollback cleanly');
  });

  console.log(`\nAll ${passed} V4.4 foundation tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
