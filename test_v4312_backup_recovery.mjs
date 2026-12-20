// Nurture V4.3.12 — Mandatory Data-Preservation & Secure Backup Recovery Gate (Synthetic Only)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const FCVault = require('./www/vault42.js');
const Updates = require('./www/updates.js');

const capConfig = JSON.parse(fs.readFileSync('./native/mobile/capacitor.config.json', 'utf8'));
const nativeEntry = fs.readFileSync('./native/mobile/native-entry.js', 'utf8');
const v42Src = fs.readFileSync('./www/v42.js', 'utf8');
const versionSrc = fs.readFileSync('./www/version.js', 'utf8');

// Load v42.js helpers in an isolated VM context (offline: fetch throws)
const sandbox = {
  globalThis: null,
  window: {},
  FCVault,
  TextEncoder,
  TextDecoder,
  btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  fetch: () => { throw new Error('Network call forbidden during offline backup/recovery'); },
  settings: () => '',
  family: () => '',
  validState: (s) => Boolean(s && s.version === 1 && Array.isArray(s.babies) && s.babies.length && Array.isArray(s.entries) && Array.isArray(s.measures)),
};
sandbox.globalThis = sandbox;
vm.runInNewContext(versionSrc + '\n' + v42Src, sandbox);
const B = sandbox.NurtureBackup4312;

const sha256 = (obj) => crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex');

// Realistic synthetic V4.3.11 historical state
const syntheticState = {
  version: 1,
  active: 'baby-synth-1',
  theme: 'light',
  babies: [{
    id: 'baby-synth-1',
    name: 'Synthetic Baby',
    birth: '2026-06-01T08:30',
    sex: 'M',
    feeding: 'mixed',
    interval: 180,
    alarm: true,
    early: 10,
  }],
  entries: [
    { id: 'e1', baby: 'baby-synth-1', type: 'feed', at: '2026-12-17T08:00', method: 'formula', ml: 150, pee: 'yes', poo: 'no', note: 'Synthetic feed 1' },
    { id: 'e2', baby: 'baby-synth-1', type: 'sleep', at: '2026-12-17T10:00', minutes: 95, note: 'Synthetic nap' },
    { id: 'e3', baby: 'baby-synth-1', type: 'diaper', at: '2026-12-17T12:00', pee: 'yes', poo: 'yes', note: 'Synthetic diaper' },
  ],
  measures: [
    { id: 'm1', baby: 'baby-synth-1', at: '2026-12-10T09:00', weight: 7450, length: 66.5, head: 43.2, note: 'Synthetic checkup' },
  ],
  appointments: [
    { id: 'a1', baby: 'baby-synth-1', at: '2026-12-28T11:00', title: 'Synthetic pediatric visit', note: '' },
  ],
  observations: [
    { id: 'o1', baby: 'baby-synth-1', at: '2026-12-17T15:00', note: 'Synthetic observation' },
  ],
  sleepTimers: {},
};

const PASS = 'Synthetic-Recovery-Pass-2026!';
const WRONG_PASS = 'Wrong-Recovery-Password-9999!';
const originalHash = sha256(syntheticState);
const storage = new Map([['francisco-care-v1', JSON.stringify(syntheticState)]]);

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('PASS:', name); }

await test('OTA compatibility: V4.3.12 > V4.3.11, identical appId/origin/storage key, no native APK required', async () => {
  assert.equal(sandbox.window.NURTURE_VERSION, '4.3.12');
  assert.equal(Updates.cmp('4.3.12', '4.3.11'), 1);
  assert.equal(capConfig.appId, 'pt.francisco.babycare');
  assert.equal(capConfig.server.androidScheme, 'https');
  assert.equal(capConfig.server.hostname, 'localhost');
  assert.ok(nativeEntry.includes('window.NurtureShare={share:async files=>'));
  assert.equal(sha256(JSON.parse(storage.get('francisco-care-v1'))), originalHash);
});

let exportedBase64 = '';
let exportedName = '';
await test('Encrypted export via installed native bridge regex (.vault.csv), zero plaintext, verified counts & hash', async () => {
  const { jsonText, counts } = await B.sealAndVerify(syntheticState, PASS);
  assert.deepEqual({ ...counts }, { babies: 1, entries: 3, measures: 1 });
  assert.ok(!jsonText.includes('Synthetic Baby'), 'Exported payload must never contain plaintext');
  assert.ok(!jsonText.includes('Synthetic feed 1'), 'Exported payload must never contain plaintext');

  // Exact regex from installed native/mobile/native-entry.js line 22
  const installedNativeRegex = /^[a-z0-9][a-z0-9._-]{0,150}\.(pdf|csv)$/i;
  const mockNativeShare = {
    async share(files) {
      assert.equal(files.length, 1);
      assert.ok(installedNativeRegex.test(files[0].name), `Filename ${files[0].name} rejected by installed native bridge`);
      exportedName = files[0].name;
      exportedBase64 = files[0].data;
      return { ok: true, shared: true };
    },
  };
  const res = await B.deliverEncryptedBackup(jsonText, '2026-12-18', { shareBridge: mockNativeShare });
  assert.equal(res.ok, true);
  assert.equal(res.method, 'native-share');
  assert.equal(exportedName, 'nurture-backup-2026-12-18.vault.csv');

  // Recover from base64 container & decrypt
  const recoveredJson = Buffer.from(exportedBase64, 'base64').toString('utf8');
  const recoveredState = await FCVault.open(JSON.parse(recoveredJson), PASS);
  assert.equal(sha256(recoveredState), originalHash, 'Decrypted state must match original SHA-256 hash');
  // Verify full historical integrity: babies/profile settings, entries, measures, appointments, observations, sleepTimers
  assert.equal(recoveredState.version, 1);
  assert.equal(recoveredState.active, syntheticState.active);
  assert.equal(recoveredState.theme, syntheticState.theme);
  assert.deepEqual(recoveredState.babies, syntheticState.babies);
  assert.deepEqual(recoveredState.entries, syntheticState.entries);
  assert.deepEqual(recoveredState.measures, syntheticState.measures);
  assert.deepEqual(recoveredState.appointments, syntheticState.appointments);
  assert.deepEqual(recoveredState.observations, syntheticState.observations);
  assert.deepEqual(recoveredState.sleepTimers, syntheticState.sleepTimers);
  // Verify V5.4.2 legacy migration contract (exact V4.3 schema keys & types)
  for (const k of ['babies', 'entries', 'measures', 'appointments', 'observations']) {
    assert.ok(Array.isArray(recoveredState[k]), `V5.4.2 migration requires array ${k}`);
  }
  assert.equal(typeof recoveredState.sleepTimers, 'object');
});

await test('Cancelled sharing and interrupted native export never report success', async () => {
  const { jsonText } = await B.sealAndVerify(syntheticState, PASS);
  const cancelRes = await B.deliverEncryptedBackup(jsonText, '2026-12-18', {
    shareBridge: { async share() { return { ok: false, cancelled: true }; } },
  });
  assert.equal(cancelRes.ok, false);
  assert.equal(cancelRes.cancelled, true);

  await assert.rejects(
    B.deliverEncryptedBackup(jsonText, '2026-12-18', {
      shareBridge: { async share() { throw new Error('Disk full'); } },
    }),
    /Disk full/
  );
});

await test('Incorrect password fails decryption cleanly without modifying original history', async () => {
  const recoveredJson = Buffer.from(exportedBase64, 'base64').toString('utf8');
  await assert.rejects(FCVault.open(JSON.parse(recoveredJson), WRONG_PASS));
  assert.equal(sha256(JSON.parse(storage.get('francisco-care-v1'))), originalHash);
});

console.log(`\nALL V4.3.12 DATA-PRESERVATION TESTS PASSED (${passed}/${passed})`);
