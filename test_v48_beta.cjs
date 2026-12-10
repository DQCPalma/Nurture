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

  await test('Record-specific ambiguity resolution unblocks ONLY when every blocking warning key is resolved', async () => {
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
      ],
      measures: [],
      appointments: [],
      observations: [],
      sleepTimers: {},
    };

    const initial = await LegacyMigration.previewLegacyMigration(backup);
    assert.equal(initial.requiresResolution, true);
    assert.ok(initial.blockingIssues.length >= 3);
    assert.ok(initial.blockingIssues.every((w) => typeof w.key === 'string' && w.key.includes(':')));

    // Resolving only 1 key must STILL block
    const partial = await LegacyMigration.previewLegacyMigration(backup, {
      resolutions: { resolvedWarningKeys: [initial.blockingIssues[0].key] },
    });
    assert.equal(partial.requiresResolution, true);
    assert.equal(partial.blockingIssues.length, initial.blockingIssues.length - 1);

    // Resolving ALL specific warning keys unblocks safely
    const allKeys = initial.blockingIssues.map((w) => w.key);
    const resolved = await LegacyMigration.previewLegacyMigration(backup, {
      resolutions: { resolvedWarningKeys: allKeys },
    });
    assert.equal(resolved.requiresResolution, false);
    assert.equal(resolved.canMigrate, true);
  });

  await test('Service worker precaches versioned manifest & cleans ONLY Nurture-owned caches', async () => {
    const sw = fs.readFileSync(path.join(__dirname, 'app-v45/public/sw.js'), 'utf8');
    assert.ok(sw.includes("CACHE_PREFIX = 'nurture-universal-shell-'"));
    assert.ok(sw.includes('precache-manifest.json'), 'SW must precache versioned Vite assets');
    assert.ok(sw.includes('k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME'), 'SW must only clean Nurture-owned caches');
    assert.ok(sw.includes('isNurtureStaticAsset'), 'SW must restrict caching to Nurture static assets');
  });

  await test('Notification adapter distinguishes scheduled native vs immediate browser preview & marks family push unverified', async () => {
    assert.equal(Version.APP_VERSION, '4.8.0-beta.1');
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
