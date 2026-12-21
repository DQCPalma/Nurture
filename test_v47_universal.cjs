'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Version = require('./src/v44/version.js');
const Persistence = require('./src/v44/persistence/localAdapter.js');
const IncrementalSync = require('./src/v44/sync/incrementalSync.js');
const Platform = require('./src/v44/platform/adapters.js');
const LegacyMigration = require('./src/v44/migration/legacyMigration.js');
const FCVault = require('./www/vault42.js');
const Report = require('./www/report.js');
const DocImport = require('./www/docimport.js');
const Knowledge = require('./www/knowledge.js');
const Intelligence = require('./www/intelligence.js');

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  await test('Idempotent V4.5 -> V4.7 store migration preserves accounts, namespaces, outbox, conflicts, cursors & never overwrites existing data', async () => {
    const legacyV45 = Persistence.createMemoryAdapter();
    await legacyV45.writeMeta('supabase_session_v45', { access_token: 'tok-v45', user: { id: 'u1' } });
    await legacyV45.writeMeta('selected_family:u1', 'fam-1');
    await legacyV45.writeMeta('sleep_timers:acct:u1:fam:fam-1', { b1: '2026-12-10T01:00:00Z' });

    const syncOld = IncrementalSync.createIncrementalSyncEngine({ persistence: legacyV45, namespace: 'acct:u1:fam:fam-1' });
    await syncOld.mutateAndEnqueue({
      collection: 'care_records',
      recordId: 'r-v45',
      action: 'upsert',
      payload: { baby_id: 'b1', record_type: 'feed', payload: { ml: 115, customLegacyField: 'preserved' } },
      idempotencyKey: 'op-v45-1',
    });

    const targetV47 = Persistence.createMemoryAdapter();
    // Pre-existing key in target must NEVER be overwritten
    await targetV47.writeMeta('selected_family:u1', 'fam-existing-in-v47');

    const res1 = await Persistence.migratePersistenceStore(legacyV45, targetV47, 'nurture-v45-local->nurture-universal-local');
    assert.equal(res1.migrated, true);
    assert.ok(res1.copiedKeys >= 3);
    assert.equal(res1.skippedKeys, 1, 'Existing target key must be preserved, not overwritten');

    assert.equal((await targetV47.readMeta('supabase_session_v45')).access_token, 'tok-v45');
    assert.equal(await targetV47.readMeta('selected_family:u1'), 'fam-existing-in-v47');
    assert.equal((await targetV47.readMeta('sleep_timers:acct:u1:fam:fam-1')).b1, '2026-12-10T01:00:00Z');

    const syncNew = IncrementalSync.createIncrementalSyncEngine({ persistence: targetV47, namespace: 'acct:u1:fam:fam-1' });
    await syncNew.hydrate();
    assert.equal(syncNew.getSnapshot().pendingOutboxCount, 1);
    assert.equal(syncNew.getActiveRecords('care_records')[0].payload.payload.customLegacyField, 'preserved');

    // Second run is an idempotent no-op
    const res2 = await Persistence.migratePersistenceStore(legacyV45, targetV47, 'nurture-v45-local->nurture-universal-local');
    assert.equal(res2.alreadyCompleted, true);
    assert.equal(res2.copiedKeys, 0);
  });

  await test('Legacy backup + FCVault encrypted round-trip preserves unsupported payload fields', async () => {
    const legacyBackup = {
      version: 1,
      active: 'b1',
      theme: 'light',
      babies: [{ id: 'b1', name: 'Bebé V47', birth: '2026-10-01T08:00:00Z', sex: 'F', gestation: '39', feeding: 'mixed', customBabyMeta: 'keep-baby' }],
      entries: [{ id: 'e1', baby: 'b1', type: 'feed', at: '2026-12-10T08:00:00Z', method: 'formula', ml: 120, customField: 'keep-entry' }],
      measures: [{ id: 'm1', baby: 'b1', at: '2026-12-09T10:00:00Z', weight: 5100, note: 'OK' }],
      appointments: [{ id: 'a1', baby: 'b1', at: '2026-12-20T10:00:00Z', title: 'Pediatra', note: '' }],
      observations: [],
      sleepTimers: {},
    };
    const pass = 'v47-synthetic-vault-passphrase';
    const sealed = await FCVault.seal(legacyBackup, pass);
    const preview = await LegacyMigration.previewLegacyMigration(sealed, { password: pass, vault: FCVault });
    assert.equal(preview.encrypted, true);
    assert.equal(preview.canMigrate, true);
    assert.equal(preview.plan.babies[0].payload.customBabyMeta, 'keep-baby');
    assert.equal(preview.plan.entries[0].payload.customField, 'keep-entry');

    // Verify reused Report CSV, DocImport, and Knowledge modules
    globalThis.BCI31 = Intelligence;
    const data = Report.collect(legacyBackup, 'b1', '2026-12-01', '2026-12-10', new Date('2026-12-10T10:00:00Z'));
    const sets = Report.csvSets(data);
    assert.ok(sets.registos && Report.toCSV(sets.registos.rows).includes('120'));
    assert.ok(Array.isArray(Knowledge.topics) && Knowledge.topics.length > 0);
    const parsedDoc = DocImport.parseBabyText('08h15 Bebeu 120 ml xixi sim', { referenceDate: new Date('2026-12-10T10:00:00Z') });
    assert.ok(parsedDoc && typeof parsedDoc === 'object');
  });

  await test('PWA manifest, icons, safe service worker (no API/auth caching) & Cloudflare CSP headers', async () => {
    const pub = path.join(__dirname, 'app-v45', 'public');
    const manifest = JSON.parse(fs.readFileSync(path.join(pub, 'manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.display, 'standalone');
    assert.ok(manifest.icons.length >= 2);
    assert.ok(fs.existsSync(path.join(pub, 'icon-192.png')));
    assert.ok(fs.existsSync(path.join(pub, 'icon-512.png')));

    const sw = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8');
    assert.ok(sw.includes("request.method !== 'GET'"), 'SW must bypass non-GET requests');
    assert.ok(sw.includes("has('Authorization')"), 'SW must bypass Authorization-bearing requests');
    assert.ok(sw.includes("includes('supabase')") && sw.includes("includes('/api/')"), 'SW must never cache API or Supabase responses');
    assert.ok(sw.includes('SKIP_WAITING'), 'SW must support safe update activation');

    const headers = fs.readFileSync(path.join(pub, '_headers'), 'utf8');
    assert.ok(headers.includes('Content-Security-Policy:'));
    assert.ok(headers.includes('X-Content-Type-Options: nosniff'));
  });

  await test('Centralized version & platform adapter boundaries', async () => {
    assert.ok(typeof Version.APP_VERSION === 'string' && /^[4567]\./.test(Version.APP_VERSION));
    assert.equal(Version.CANONICAL_IDB_NAME, 'nurture-universal-local');
    assert.equal(Platform.detectPlatform(), 'node');
    const pushCaps = Platform.getFamilyPushCapabilities();
    assert.equal(pushCaps.independentAlarmRequired, true);
    const store = Persistence.createMemoryAdapter();
    const sec = Platform.createSecureSessionStorage(store);
    await sec.writeSession('sess', { ok: true });
    assert.deepEqual(await sec.readSession('sess'), { ok: true });
  });

  console.log(`\nAll ${passed} V4.7 Universal App tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
