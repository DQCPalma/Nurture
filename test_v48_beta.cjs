'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const LegacyMigration = require('./src/v44/migration/legacyMigration.js');
const Platform = require('./src/v44/platform/adapters.js');
const Version = require('./src/v44/version.js');

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  await test('Migration warnings require actual concrete resolution values (mere acknowledgement stays blocked)', async () => {
    const backup = {
      version: 1,
      active: 'b1',
      theme: 'light',
      babies: [
        { id: 'b1', name: 'Bebé Demo', birth: '2026-10-01T08:00' },
        { id: 'b2', name: 'Bebé Demo', birth: '2026-10-01T08:05:00Z' },
      ],
      entries: [
        { id: 'e1', baby: 'b1', type: 'feed', at: '2026-12-08T08:00', ml: 110 },
        { id: 'e1', baby: 'orphan_b', type: 'feed', at: 'bad-ts', ml: 90 },
      ],
      measures: [],
      appointments: [],
      observations: [],
      sleepTimers: {},
    };

    const initial = await LegacyMigration.previewLegacyMigration(backup);
    assert.equal(initial.requiresResolution, true);

    // Mere acknowledgement (passing resolvedWarningKeys without real values) MUST remain blocked
    const fakeAck = await LegacyMigration.previewLegacyMigration(backup, {
      resolutions: { resolvedWarningKeys: initial.blockingIssues.map((w) => w.key) },
    });
    assert.equal(fakeAck.requiresResolution, true, 'Mere acknowledgement must NOT unblock migration');

    // Supplying concrete resolution values actually mutates the plan and unblocks
    const byCode = (code) => initial.blockingIssues.filter((w) => w.code === code);
    const tzMap = {};
    for (const w of [...byCode('MISSING_TIMEZONE'), ...byCode('AMBIGUOUS_OR_MISSING_TZ')]) {
      tzMap[w.key] = 'Europe/Lisbon';
    }
    const rekeyIds = {};
    for (const w of byCode('DUPLICATE_ID')) rekeyIds[w.key] = 'e1_unique_fixed';
    const reassignOrphanBaby = {};
    for (const w of byCode('ORPHAN_BABY_REF')) reassignOrphanBaby[w.key] = 'b2';
    const correctedTimestamps = {};
    for (const w of byCode('INVALID_TIMESTAMP')) correctedTimestamps[w.key] = '2026-12-08T09:00:00Z';

    const resolved = await LegacyMigration.previewLegacyMigration(backup, {
      resolutions: {
        timezoneMap: tzMap,
        rekeyIds,
        reassignOrphanBaby,
        correctedTimestamps,
        babyNameDecisions: { 'bebe demo': { action: 'keep-distinct' } },
      },
    });
    assert.equal(resolved.requiresResolution, false);
    assert.equal(resolved.canMigrate, true);
    assert.equal(resolved.plan.babies[0].birthTz, 'Europe/Lisbon');
    assert.equal(resolved.plan.babies[0].birthRaw, '2026-10-01T08:00');
    // Oct 1 in Europe/Lisbon is WEST (UTC+1), so 08:00 local -> 07:00:00.000Z
    assert.equal(resolved.plan.babies[0].birthIso, '2026-10-01T07:00:00.000Z');
    // Dec 8 in Europe/Lisbon is WET (UTC+0), so 08:00 local -> 08:00:00.000Z
    assert.equal(resolved.plan.entries[0].recordedAtRaw, '2026-12-08T08:00');
    assert.equal(resolved.plan.entries[0].recordedAtIso, '2026-12-08T08:00:00.000Z');
    assert.equal(resolved.plan.entries[1].legacyId, 'e1_unique_fixed');
    assert.equal(resolved.plan.entries[1].babyLegacyId, 'b2');
    assert.equal(resolved.plan.entries[1].recordedAtIso, '2026-12-08T09:00:00.000Z');
  });

  await test('Service worker precaches versioned manifest & cleans ONLY Nurture-owned caches', async () => {
    const sw = fs.readFileSync(path.join(__dirname, 'app-v45/public/sw.js'), 'utf8');
    assert.ok(sw.includes("CACHE_PREFIX = 'nurture-universal-shell-'"));
    assert.ok(sw.includes('precache-manifest.json'), 'SW must precache versioned Vite assets');
    assert.ok(sw.includes('k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME'), 'SW must only clean Nurture-owned caches');
    assert.ok(sw.includes('isNurtureStaticAsset'), 'SW must restrict caching to Nurture static assets');
  });

  await test('Notification adapter distinguishes scheduled native vs immediate browser preview & marks family push unverified', async () => {
    assert.ok(typeof Version.APP_VERSION === 'string' && /^[4567]\./.test(Version.APP_VERSION));
    const res = await Platform.scheduleLocalNotification({ title: 'T', body: 'B' });
    assert.equal(res.deliveryMode, 'unavailable');
    assert.equal(res.independentAlarmRequired, true);
    const pushCaps = Platform.getFamilyPushCapabilities();
    assert.equal(pushCaps.liveDeliveryVerified, false);
  });

  await test('Private beta SQL migration defines beta_allowlist & account data deletion RPC', async () => {
    const sql = fs.readFileSync(path.join(__dirname, 'supabase/migrations/202612100003_v48_private_beta_gate.sql'), 'utf8');
    assert.ok(sql.includes('CREATE TABLE IF NOT EXISTS public.beta_allowlist'));
    assert.ok(sql.includes('FORCE ROW LEVEL SECURITY'));
    assert.ok(sql.includes('nurture_is_beta_allowed'));
    assert.ok(sql.includes('nurture_delete_my_account_data'));
  });

  console.log(`\nAll ${passed} V4.8 Private Beta tests passed.`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
