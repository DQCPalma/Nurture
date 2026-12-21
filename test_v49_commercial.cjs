'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Domain = require('./src/v44/domain/schema.js');
const LegacyMigration = require('./src/v44/migration/legacyMigration.js');
const Reminders = require('./src/v44/notifications/reminderEngine.js');
const Entitlements = require('./src/v44/entitlements/boundaries.js');
const Version = require('./src/v44/version.js');

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  await test('DST spring-forward nonexistent & fall-back ambiguous local time detection', async () => {
    // Europe/Lisbon 2026-03-29 01:00 -> 02:00 spring forward: 01:30 does not exist
    const spring = Domain.inspectLocalWithTimezone('2026-03-29T01:30', 'Europe/Lisbon');
    assert.equal(spring.dstNonexistent, true, 'Spring-forward gap must be flagged dstNonexistent');

    // Europe/Lisbon 2026-10-25 02:00 -> 01:00 fall back: 01:30 occurs twice
    const fall = Domain.inspectLocalWithTimezone('2026-10-25T01:30', 'Europe/Lisbon');
    assert.equal(fall.dstAmbiguous, true, 'Fall-back fold must be flagged dstAmbiguous');
    assert.equal(fall.dstNonexistent, false);

    // Normal winter date is neither nonexistent nor ambiguous
    const normal = Domain.inspectLocalWithTimezone('2026-12-08T08:00', 'Europe/Lisbon');
    assert.equal(normal.dstNonexistent, false);
    assert.equal(normal.dstAmbiguous, false);
    assert.equal(normal.iso, '2026-12-08T08:00:00.000Z');
  });

  await test('Resumable idempotent legacy import with per-baby counts & reconciliation report', async () => {
    const backup = {
      version: 1,
      active: 'b1',
      theme: 'light',
      babies: [
        { id: 'b1', name: 'Bebé 1', birth: '2026-10-01T08:00:00Z' },
        { id: 'b2', name: 'Bebé 2', birth: '2026-10-01T08:05:00Z' },
      ],
      entries: [
        { id: 'e1', baby: 'b1', type: 'feed', at: '2026-12-08T08:00:00Z', ml: 110, extra: 'keep' },
        { id: 'e2', baby: 'b2', type: 'diaper', at: '2026-12-08T09:00:00Z', pee: 'yes' },
      ],
      measures: [],
      appointments: [],
      observations: [],
      sleepTimers: {},
    };

    const preview = await LegacyMigration.previewLegacyMigration(backup);
    assert.equal(preview.canMigrate, true);
    assert.equal(preview.counts.perBaby.b1.entries, 1);
    assert.equal(preview.counts.perBaby.b2.entries, 1);

    // Simulate interrupted import (fails on 3rd item) then resume from checkpoint
    let calls = 0;
    let savedCheckpoint = [];
    const run1 = await LegacyMigration.runResumableLegacyImport(preview, {
      authorized: true,
      applyItem: async () => {
        calls++;
        if (calls === 3) throw new Error('SimulatedNetworkDrop');
      },
      onCheckpoint: async (keys) => { savedCheckpoint = keys; },
    });
    assert.equal(run1.reconciled, false);
    assert.equal(run1.failedCount, 1);
    assert.equal(run1.importedCount, 3);

    // Resume using savedCheckpoint -> skips already-imported 3 items, imports remaining 1, reconciles!
    const run2 = await LegacyMigration.runResumableLegacyImport(preview, {
      authorized: true,
      completedKeys: savedCheckpoint,
      applyItem: async () => {},
    });
    assert.equal(run2.reconciled, true);
    assert.equal(run2.skippedResumedCount, 3);
    assert.equal(run2.importedCount, 1);
    assert.equal(run2.expectedTotal, 4);
  });

  await test('Notification engine enforces quiet hours, deduplication, and zero-PII payloads', async () => {
    const engine = Reminders.createReminderEngine({
      enabled: true,
      caregiverUpdates: true,
      feedReminders: true,
      quietStartHour: 22,
      quietEndHour: 7,
      locale: 'pt-PT',
    });

    // Quiet hour (23:30) suppressed
    const quiet = engine.shouldEmit({ kind: 'family_update', dedupeKey: 'ev-1', now: new Date('2026-12-10T23:30:00') });
    assert.equal(quiet.emit, false);
    assert.equal(quiet.reason, 'quiet_hours');

    // Daytime (10:00) emits privacy-safe generic payload
    const day1 = engine.shouldEmit({ kind: 'family_update', dedupeKey: 'ev-1', now: new Date('2026-12-10T10:00:00') });
    assert.equal(day1.emit, true);
    assert.equal(day1.payload.containsSensitiveData, false);
    assert.equal(day1.payload.independentAlarmRequired, true);

    // Duplicate dedupeKey within window is suppressed
    const dup = engine.shouldEmit({ kind: 'family_update', dedupeKey: 'ev-1', now: new Date('2026-12-10T10:01:00') });
    assert.equal(dup.emit, false);
    assert.equal(dup.reason, 'duplicate');
  });

  await test('Commercial entitlements keep all core features free & strictly disable external AI', async () => {
    assert.match(Version.APP_VERSION, /^(4\.9\.|[567]\.)/);
    const ent = Entitlements.createEntitlements({ edition: 'beta-free' });
    assert.equal(ent.paymentsEnabled, false);
    assert.equal(ent.externalAIEnabled, false);
    assert.equal(ent.isFeatureEnabled('tracking'), true);
    assert.equal(ent.isFeatureEnabled('family_sharing'), true);
    assert.equal(ent.isFeatureEnabled('reports_pdf_csv'), true);
    assert.equal(ent.isFeatureEnabled('encrypted_backups'), true);
    assert.equal(ent.isFeatureEnabled('optional_ai_companion'), false);
    assert.throws(() => ent.assertExternalAIAllowed(), /External AI is disabled/);
  });

  await test('Revoked-user purgeNamespaceCache wipes cached cloud records & outbox durably', async () => {
    const Persistence = require('./src/v44/persistence/localAdapter.js');
    const IncrementalSync = require('./src/v44/sync/incrementalSync.js');
    const store = Persistence.createMemoryAdapter();
    const sync = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: 'acct:u1:fam:f1' });
    await sync.mutateAndEnqueue({
      collection: 'care_records',
      recordId: 'r-secret',
      action: 'upsert',
      payload: { baby_id: 'b1', record_type: 'feed', payload: { ml: 120 } },
      idempotencyKey: 'op-sec-1',
    });
    assert.equal(sync.getActiveRecords('care_records').length, 1);

    await sync.purgeNamespaceCache();
    assert.equal(sync.getActiveRecords('care_records').length, 0);
    assert.equal(sync.getSnapshot().pendingOutboxCount, 0);

    // Hydrate fresh engine -> revoked user MUST NOT see cached cloud records
    const syncReloaded = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: 'acct:u1:fam:f1' });
    await syncReloaded.hydrate();
    assert.equal(syncReloaded.getActiveRecords('care_records').length, 0);
  });

  await test('Re-importing same backup twice creates zero duplicates and reconciles against actual persisted records', async () => {
    const Persistence = require('./src/v44/persistence/localAdapter.js');
    const IncrementalSync = require('./src/v44/sync/incrementalSync.js');
    const store = Persistence.createMemoryAdapter();
    const ns = 'acct:synth:fam:reimport';
    const sync = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: ns });

    const backup = {
      version: 1,
      active: 'b-synth-1',
      theme: 'light',
      babies: [{ id: 'b-synth-1', name: 'Eva', birth: '2026-09-01T08:00:00Z' }],
      entries: [
        { id: 'e-synth-1', baby: 'b-synth-1', type: 'feed', at: '2026-10-01T10:00:00Z', ml: 110 },
        { id: 'e-synth-2', baby: 'b-synth-1', type: 'diaper', at: '2026-10-01T12:00:00Z', kind: 'wet' },
      ],
      measures: [],
      appointments: [],
      observations: [],
      sleepTimers: {},
    };
    const preview = await LegacyMigration.previewLegacyMigration(backup, { defaultTimezone: 'UTC' });
    assert.equal(preview.canMigrate, true);

    const idMap = {};
    let seq = 0;
    const toDstCol = (col) => (col === 'babies' ? 'babies' : 'care_records');
    const runOnce = async (completedKeys) =>
      LegacyMigration.runResumableLegacyImport(preview, {
        authorized: true,
        completedKeys,
        isAlreadyPersisted: (col, item) => {
          const dst = toDstCol(col);
          return sync.getActiveRecords(dst).some((r) => r.payload?.legacy_id === item.legacyId);
        },
        prepareVerification: async () => {
          const persisted = await store.readMeta(`sync_engine_v45:${ns}`);
          return (persisted?.records || []).map(([, v]) => v).filter((v) => v && !v.deletedAt);
        },
        verifyPersisted: (col, item, persistedRecords) => {
          const dst = toDstCol(col);
          return persistedRecords.some((r) => r.collection === dst && r.payload?.legacy_id === item.legacyId);
        },
        applyItem: async (col, item) => {
          const dst = toDstCol(col);
          const mapKey = `${dst}:${item.legacyId}`;
          if (!idMap[mapKey]) idMap[mapKey] = `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
          await sync.mutateAndEnqueue({
            collection: dst,
            recordId: idMap[mapKey],
            action: 'upsert',
            payload: { legacy_id: item.legacyId, name: item.name || '' },
            idempotencyKey: item.idempotencyKey,
          });
        },
      });

    // First import: persists 3 records
    const r1 = await runOnce([]);
    assert.equal(r1.reconciled, true);
    assert.equal(r1.reconciliationMode, 'persisted-store');
    assert.equal(r1.importedCount, 3);
    assert.equal(r1.verifiedPersistedCount, 3);
    assert.equal(r1.missingAfterImport.length, 0);
    assert.equal(sync.getActiveRecords('babies').length, 1);
    assert.equal(sync.getActiveRecords('care_records').length, 2);

    // Second import of the EXACT SAME backup with EMPTY checkpoint: MUST NOT duplicate
    const r2 = await runOnce([]);
    assert.equal(r2.reconciled, true);
    assert.equal(r2.importedCount, 0);
    assert.equal(r2.skippedExistingCount, 3);
    assert.equal(r2.verifiedPersistedCount, 3);
    assert.equal(sync.getActiveRecords('babies').length, 1);
    assert.equal(sync.getActiveRecords('care_records').length, 2);

    // Reconciliation MUST FAIL if applyItem does not actually persist records to durable storage
    const broken = await LegacyMigration.runResumableLegacyImport(preview, {
      authorized: true,
      completedKeys: [],
      applyItem: async () => { /* no-op: simulates lost write */ },
      verifyPersisted: async () => false,
    });
    assert.equal(broken.reconciled, false);
    assert.equal(broken.verifiedPersistedCount, 0);
    assert.equal(broken.missingAfterImport.length, 3);
  });

  await test('i18n dictionary covers pt-PT, en, es-ES and legal/distribution docs exist', async () => {
    const i18nSrc = fs.readFileSync(path.join(__dirname, 'app-v45/src/lib/i18n.ts'), 'utf8');
    assert.ok(i18nSrc.includes("'pt-PT':") && i18nSrc.includes('en:') && i18nSrc.includes("'es-ES':"));
    const appSrc = fs.readFileSync(path.join(__dirname, 'app-v45/src/App.tsx'), 'utf8');
    assert.ok(appSrc.includes('#invite='), 'Invite links must use hash fragments rather than query parameters');
    assert.ok(fs.existsSync(path.join(__dirname, 'docs/PRIVACY_AND_TERMS_DRAFT.md')));
    assert.ok(fs.existsSync(path.join(__dirname, 'docs/DISTRIBUTION_CHECKLIST.md')));
  });

  console.log(`\nAll ${passed} V4.9 Commercial Readiness tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
