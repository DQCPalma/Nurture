'use strict';
// Nurture V5.0 — synthetic regression, security and data-integrity tests (no network, no real data).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const WebPush = require('./src/v44/notifications/webPush.js');
const ClientDeletion = require('./src/v44/account/deletionPolicy.js');
const Intelligence = require('./src/v44/intelligence/contracts.js');
const Persistence = require('./src/v44/persistence/localAdapter.js');
const Version = require('./src/v44/version.js');

const U1 = 'a5000000-0000-4000-8000-000000000001';

function jwtFor(sub, amrSecondsAgo, nowMs) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const amr = amrSecondsAgo === null ? [] : [{ method: 'password', timestamp: Math.floor(nowMs / 1000) - amrSecondsAgo }];
  return `${b64({ alg: 'HS256' })}.${b64({ sub, amr })}.sig`;
}

function fakeOps(overrides) {
  const state = { requests: new Map(), attempts: 0, users: new Set([U1]), purged: 0, deleted: 0, revoked: 0, failDeleteOnce: false, blocked: false };
  const ops = {
    state,
    async verifyUser(jwt) {
      const sub = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).sub;
      return state.users.has(sub) ? { id: sub, email: 'synthetic@example.test', emailConfirmed: true } : null;
    },
    async hash(t) { return require('node:crypto').createHash('sha256').update(t).digest('hex'); },
    async getRequest(k) { return state.requests.get(k) || null; },
    async saveRequest(k, lease, status, summary) {
      assert.equal(state.requests.get(k).lease, lease);
      state.requests.set(k, { ...state.requests.get(k), status, summary, lease: null });
    },
    async releaseAttempt(k, lease) {
      const row = state.requests.get(k);
      await ops.saveRequest(k, lease, 'failed', row.summary);
    },
    async beginAttempt(_userId, userHash, key) {
      const row = state.requests.get(key);
      if (row && row.user_id_hash !== userHash) return { code: 'conflict' };
      if (row?.status === 'completed') return { code: 'completed', summary: row.summary };
      if ([...state.requests.values()].some((r) => r.user_id_hash === userHash && r.lease)) return { code: 'busy' };
      if (state.attempts >= 3) return { code: 'rate_limited' };
      const lease = String(++state.attempts);
      state.requests.set(key, { ...row, lease, user_id_hash: userHash, status: 'in_progress' });
      return { code: 'claimed', lease, summary: row?.summary };
    },
    async verifyPassword(_e, pw) { return pw === 'correct horse battery'; },
    async authUserExists(id) { return state.users.has(id); },
    async purgeAccountData(_userId, key, lease, tokenHash) {
      if (state.blocked) throw Object.assign(new Error('SOLE_OWNER_WITH_MEMBERS'), { code: 'NU409', details: JSON.stringify([{ familyId: 'f1' }]) });
      const row = state.requests.get(key);
      assert.equal(row.lease, lease);
      const purge = row.summary?.purge || { ok: true, soloFamiliesDeleted: 1, sharedFamiliesLeft: 1, sharedFamilyRecordsPreserved: true };
      if (!row.summary?.purge) state.purged++;
      state.requests.set(key, { ...row, summary: { purge }, token_hash: tokenHash });
      return purge;
    },
    async revokeSessions() { state.revoked++; },
    async deleteAuthUser(id) {
      if (state.failDeleteOnce) { state.failDeleteOnce = false; throw new Error('transient'); }
      state.users.delete(id); state.deleted++;
    },
    ...(overrides || {}),
  };
  return ops;
}

async function run() {
  let passed = 0;
  async function test(name, fn) { await fn(); passed++; console.log('PASS:', name); }
  const Del = await import(pathToFileURL(path.join(__dirname, 'supabase/functions/_shared/accountDeletion.mjs')).href);
  const Backup = await import(pathToFileURL(path.join(__dirname, 'tools/backup/nurture-backup.mjs')).href);
  const now = Date.parse('2026-12-10T12:00:00Z');
  const body = { confirmText: 'DELETE MY ACCOUNT', idempotencyKey: 'del_synthetic_0001' };

  // ---------- 1. Account lifecycle ----------
  await test('Deletion requires bearer token, confirmation text and a valid idempotency key', async () => {
    const ops = fakeOps();
    assert.equal((await Del.runAccountDeletion({ jwt: '', body, nowMs: now }, ops)).status, 401);
    const r1 = await Del.runAccountDeletion({ jwt: jwtFor(U1, 60, now), body: { ...body, confirmText: 'delete' }, nowMs: now }, ops);
    assert.equal(r1.body.code, 'CONFIRMATION_REQUIRED');
    const r2 = await Del.runAccountDeletion({ jwt: jwtFor(U1, 60, now), body: { ...body, idempotencyKey: 'x y' }, nowMs: now }, ops);
    assert.equal(r2.body.code, 'IDEMPOTENCY_KEY_REQUIRED');
    assert.equal(ops.state.purged, 0);
    assert.equal(Del.REQUIRED_CONFIRMATION, ClientDeletion.REQUIRED_CONFIRMATION, 'client and server confirmation text must match');
  });

  await test('Deletion requires recent authentication (amr <= 15 min) or correct password', async () => {
    const ops = fakeOps();
    const stale = await Del.runAccountDeletion({ jwt: jwtFor(U1, 3600, now), body, nowMs: now }, ops);
    assert.equal(stale.status, 403);
    assert.equal(stale.body.code, 'REAUTH_REQUIRED');
    const wrongPw = await Del.runAccountDeletion({ jwt: jwtFor(U1, 3600, now), body: { ...body, password: 'nope' }, nowMs: now }, ops);
    assert.equal(wrongPw.status, 403);
    const okPw = await Del.runAccountDeletion({ jwt: jwtFor(U1, 3600, now), body: { ...body, password: 'correct horse battery' }, nowMs: now }, ops);
    assert.equal(okPw.status, 200);
    assert.equal(ops.state.deleted, 1);
  });

  await test('Rate limit: 3 attempts per hour', async () => {
    const ops = fakeOps();
    ops.state.attempts = 3;
    const r = await Del.runAccountDeletion({ jwt: jwtFor(U1, 60, now), body, nowMs: now }, ops);
    assert.equal(r.status, 429);
    assert.equal(ops.state.purged, 0);
  });

  await test('Sole owner of a family with other members is blocked with explanation (409), no deletion', async () => {
    const ops = fakeOps();
    ops.state.blocked = true;
    const r = await Del.runAccountDeletion({ jwt: jwtFor(U1, 60, now), body, nowMs: now }, ops);
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'SOLE_OWNER_WITH_MEMBERS');
    assert.equal(r.body.blockingFamilies.length, 1);
    assert.equal(ops.state.deleted, 0);
    assert.equal(ops.state.requests.get(body.idempotencyKey).status, 'blocked_sole_owner');
  });

  await test('Partial failure (auth delete fails) is retryable with same key; no double purge side effects; then idempotent', async () => {
    const ops = fakeOps();
    ops.state.failDeleteOnce = true;
    const first = await Del.runAccountDeletion({ jwt: jwtFor(U1, 60, now), body, nowMs: now }, ops);
    assert.equal(first.status, 500);
    assert.equal(first.body.code, 'PARTIAL_FAILURE_RETRYABLE');
    assert.deepEqual(first.body.completedSteps, ['cloud_data_purged', 'sessions_revoked']);
    const second = await Del.runAccountDeletion({ jwt: jwtFor(U1, 60, now), body, nowMs: now }, ops);
    assert.equal(second.status, 200);
    assert.equal(ops.state.deleted, 1);
    assert.equal(ops.state.requests.get(body.idempotencyKey).status, 'completed');
    // Retry after completion: token can no longer be verified, but the key + subject prove completion.
    const third = await Del.runAccountDeletion({ jwt: jwtFor(U1, 60, now), body, nowMs: now }, ops);
    assert.equal(third.status, 200);
    assert.equal(third.body.idempotentReplay, true);
    assert.equal(ops.state.deleted, 1);
    assert.equal(ops.state.purged, 1);
    const forged = await Del.runAccountDeletion({ jwt: jwtFor(U1, 25, now), body, nowMs: now }, ops);
    assert.equal(forged.status, 401);
    ops.authUserExists = async () => { throw new Error('Auth unavailable'); };
    await assert.rejects(Del.runAccountDeletion({ jwt: jwtFor(U1, 60, now), body, nowMs: now }, ops), /Auth unavailable/);
  });

  await test('Idempotency key belonging to another user is rejected; unknown deleted subject gets 401', async () => {
    const ops = fakeOps();
    ops.state.requests.set(body.idempotencyKey, { user_id_hash: 'f'.repeat(64), status: 'completed', summary: {} });
    const r = await Del.runAccountDeletion({ jwt: jwtFor(U1, 60, now), body, nowMs: now }, ops);
    assert.equal(r.status, 409);
    assert.equal(r.body.code, 'IDEMPOTENCY_KEY_CONFLICT');
    const ghost = await Del.runAccountDeletion({ jwt: jwtFor('b0000000-0000-4000-8000-000000000009', 60, now), body: { ...body, idempotencyKey: 'del_other_key_1' }, nowMs: now }, ops);
    assert.equal(ghost.status, 401);
  });

  await test('Concurrent deletion requests for one account cannot both purge', async () => {
    const ops = fakeOps();
    const jwt = jwtFor(U1, 60, now);
    const results = await Promise.all([
      Del.runAccountDeletion({ jwt, body, nowMs: now }, ops),
      Del.runAccountDeletion({ jwt, body: { ...body, idempotencyKey: 'del_second_key' }, nowMs: now }, ops),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(ops.state.purged, 1);
  });

  await test('Trusted push routes only, redirects blocked, and no full-row event accepted', async () => {
    const { isTrustedPushEndpoint, isFamilyEvent, postPush } = await import('./supabase/functions/_shared/pushTransport.mjs');
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc:xyz';
    for (const bad of [endpoint + '?next=elsewhere', 'http://web.push.apple.com/token',
      'https://fcm.googleapis.com.example.test/fcm/send/token', 'https://fcm.googleapis.com:443/fcm/send/token',
      'https://fcm.googleapis.com@127.0.0.1/fcm/send/token', endpoint + '/..', endpoint + '\n']) {
      assert.equal(isTrustedPushEndpoint(bad), false);
      await assert.rejects(postPush(bad, {}, () => assert.fail('Made outbound request')));
    }
    assert.equal(isTrustedPushEndpoint('https://web.push.apple.com/token'), true);
    assert.equal(isTrustedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/a-_'), true);
    assert.equal(await postPush(endpoint, {}, async (url, opts) => {
      assert.equal(url, endpoint);
      assert.equal(opts.redirect, 'error');
      return new Response(null, { status: 201 });
    }), 201);
    const event = { mode: 'family_update', familyId: U1, actorUserId: U1 };
    assert.equal(isFamilyEvent(event), true);
    assert.equal(isFamilyEvent({ ...event, record: { note: 'synthetic' } }), false);
    const producer = fs.readFileSync(path.join(__dirname, 'supabase/ops/install_family_push_event_trigger.sql'), 'utf8');
    assert.match(producer, /body := jsonb_build_object\('mode', 'family_update', 'familyId', NEW.family_id, 'actorUserId', v_actor\)/);
    assert.doesNotMatch(producer, /to_jsonb\(NEW\)|row_to_json/i);
  });

  await test('Remote import reconciliation checks payload and baby/family links', () => {
    const { remoteImportRowMatches } = require('./src/v44/migration/legacyMigration.js');
    const expected = { familyId: 'family', id: 'record', babyId: 'baby', collection: 'care_records',
      item: { legacyId: 'legacy', recordedAtRaw: '2026-12-10', recordedAtIso: '2026-12-10T00:00:00Z', payload: { ml: 100, kind: 'feed' } } };
    const row = { family_id: 'family', id: 'record', baby_id: 'baby', legacy_id: 'legacy',
      recorded_at: '2026-12-10T00:00:00+00:00', recorded_at_raw: '2026-12-10', payload: { kind: 'feed', ml: 100 } };
    assert.equal(remoteImportRowMatches(row, expected), true);
    for (const change of [{ baby_id: 'wrong' }, { family_id: 'wrong' }, { payload: { ml: 101, kind: 'feed' } }]) {
      assert.equal(remoteImportRowMatches({ ...row, ...change }, expected), false);
    }
  });

  await test('Client explains deletion scope (deleted / left / blocking families) before sending', async () => {
    const scope = ClientDeletion.describeDeletionScope(U1, [
      { familyId: 'solo', name: 'Solo', role: 'owner', activeMembers: [{ user_id: U1, role: 'owner', status: 'active' }] },
      { familyId: 'shared', name: 'Shared', role: 'caregiver', activeMembers: [{ user_id: U1, role: 'caregiver', status: 'active' }, { user_id: 'x', role: 'owner', status: 'active' }] },
      { familyId: 'block', name: 'Block', role: 'owner', activeMembers: [{ user_id: U1, role: 'owner', status: 'active' }, { user_id: 'y', role: 'caregiver', status: 'active' }] },
    ]);
    assert.equal(scope.canDelete, false);
    assert.deepEqual(scope.deletedFamilies.map((f) => f.familyId), ['solo']);
    assert.deepEqual(scope.leftFamilies.map((f) => f.familyId), ['shared']);
    assert.deepEqual(scope.blockingFamilies.map((f) => f.familyId), ['block']);
    assert.ok(scope.neverDeleted.includes('other_caregivers_records_in_shared_families'));
  });

  await test('Local purge removes only this account namespaces; local/demo/other accounts untouched; stable idempotency key', async () => {
    const p = Persistence.createMemoryAdapter();
    await p.writeMeta(`sync:acct:${U1}:fam:f1`, { records: [1] });
    await p.writeMeta(`sync:acct:${U1}:fam:f2`, { records: [2] });
    await p.writeMeta('sync:acct:other-user:fam:f9', { records: [9] });
    await p.writeMeta('sync:local', { records: [0] });
    const mem = new Map();
    const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
    const k1 = ClientDeletion.getOrCreateIdempotencyKey(storage);
    assert.equal(ClientDeletion.getOrCreateIdempotencyKey(storage), k1, 'retries reuse the same key');
    storage.setItem('nurture-notif-prefs', '{}');
    const res = await ClientDeletion.purgeLocalAccountData(p, U1, storage);
    assert.equal(res.removedKeys, 2);
    const keys = await p.listKeys();
    assert.ok(keys.some((k) => k.includes('other-user')));
    assert.ok(keys.some((k) => k.endsWith('sync:local')));
    assert.ok(!keys.some((k) => k.includes(`acct:${U1}:`)));
    assert.equal(storage.getItem('nurture-notif-prefs'), null);
    assert.notEqual(ClientDeletion.getOrCreateIdempotencyKey(storage), k1, 'completed deletion clears the key');
  });

  await test('"Delete local data" no longer enqueues remote deletes (would have wiped shared family records)', async () => {
    const app = fs.readFileSync('app-v45/src/App.tsx', 'utf8');
    const start = app.indexOf('onClearLocalDeviceData={');
    assert.ok(start > 0);
    const block = app.slice(start, start + 900);
    assert.ok(!block.includes('mutateAndEnqueue'), 'local clear must not enqueue sync deletes');
    assert.ok(block.includes('clearLocalRecords'));
  });

  // ---------- 2. Notifications ----------
  await test('Web Push quiet hours use the device time zone (overnight window, DST-safe)', async () => {
    const prefs = { enabled: true, quietStartHour: 22, quietEndHour: 7, timezone: 'Europe/Lisbon' };
    assert.equal(WebPush.isQuietAt('2026-07-01T21:30:00Z', prefs), true); // 22:30 Lisbon (WEST)
    assert.equal(WebPush.isQuietAt('2026-12-01T21:30:00Z', prefs), false); // 21:30 Lisbon (WET)
    assert.equal(WebPush.isQuietAt('2026-12-01T06:30:00Z', { ...prefs, timezone: 'America/New_York' }), true); // 01:30 NY
    assert.equal(WebPush.isQuietAt('2026-12-01T03:00:00Z', { ...prefs, timezone: 'Not/AZone' }), true); // falls back to UTC 03h
  });

  await test('Family update plan: actor skipped, disabled/quiet devices skipped, deterministic dedupe key', async () => {
    const recipients = [
      { userId: 'actor', deviceId: 'a1', subscriptionId: 's1', prefs: { enabled: true } },
      { userId: 'u2', deviceId: 'd2', subscriptionId: 's2', prefs: { enabled: true, caregiverUpdates: true, timezone: 'UTC' } },
      { userId: 'u3', deviceId: 'd3', subscriptionId: 's3', prefs: { enabled: true, caregiverUpdates: false } },
      { userId: 'u4', deviceId: 'd4', subscriptionId: 's4', prefs: { enabled: true, quietStartHour: 0, quietEndHour: 23, timezone: 'UTC' } },
    ];
    const at = '2026-12-10T12:01:00Z';
    const plan = WebPush.planFamilyUpdate({ familyId: 'fam', actorUserId: 'actor', at, recipients, now: at });
    assert.deepEqual(plan.send.map((s) => s.deviceId), ['d2']);
    assert.deepEqual(plan.skipped.map((s) => s.reason).sort(), ['actor', 'disabled', 'quiet_hours']);
    const again = WebPush.planFamilyUpdate({ familyId: 'fam', actorUserId: 'actor', at: '2026-12-10T12:03:00Z', recipients, now: at });
    assert.equal(again.dedupeKey, plan.dedupeKey, 'same 5-minute bucket => same dedupe key');
  });

  await test('Payloads are generic in PT/EN/ES and the privacy guard rejects extra fields or custom text', async () => {
    for (const loc of ['pt-PT', 'en', 'es-ES']) {
      for (const kind of WebPush.KINDS) {
        const p = WebPush.buildPayload(kind, loc, '3f0e2a8c-1111-4111-8111-111111111111');
        assert.equal(WebPush.payloadIsPrivacySafe(p), true);
      }
    }
    assert.equal(WebPush.payloadIsPrivacySafe({ ...WebPush.buildPayload('feed_reminder', 'en'), babyName: 'X' }), false);
    assert.equal(WebPush.payloadIsPrivacySafe({ ...WebPush.buildPayload('feed_reminder', 'en'), body: 'Baby drank 90 ml' }), false);
  });

  await test('Lifecycle distinguishes scheduled / delivered / acknowledged; due reminders hold in quiet hours then expire', async () => {
    assert.equal(WebPush.canTransition('scheduled', 'delivered'), true);
    assert.equal(WebPush.canTransition('scheduled', 'acknowledged'), false, 'cannot acknowledge what was never delivered');
    assert.equal(WebPush.canTransition('delivered', 'acknowledged'), true);
    assert.equal(WebPush.canTransition('expired', 'delivered'), false);
    const d = { kind: 'feed_reminder', scheduled_for: '2026-12-10T02:00:00Z', expires_at: '2026-12-10T02:30:00Z' };
    const prefs = { enabled: true, feedReminders: true, quietStartHour: 1, quietEndHour: 6, timezone: 'UTC' };
    assert.equal(WebPush.decideDueReminder(d, prefs, '2026-12-10T02:05:00Z').action, 'hold');
    assert.equal(WebPush.decideDueReminder(d, prefs, '2026-12-10T02:31:00Z').action, 'expire');
    assert.equal(WebPush.decideDueReminder(d, { ...prefs, quietStartHour: null }, '2026-12-10T02:05:00Z').action, 'send');
    assert.equal(WebPush.decideDueReminder(d, { ...prefs, feedReminders: false }, '2026-12-10T02:05:00Z').action, 'expire');
  });

  await test('Push service responses: 410/404 remove subscription, 5xx retry, 2xx delivered', async () => {
    assert.deepEqual(WebPush.classifyPushResponse(201), { delivery: 'delivered', subscription: 'ok' });
    assert.equal(WebPush.classifyPushResponse(410).subscription, 'remove');
    assert.equal(WebPush.classifyPushResponse(404).subscription, 'remove');
    assert.equal(WebPush.classifyPushResponse(503).delivery, 'retry');
  });

  await test('Capability detection: iOS needs Home Screen install; Android/desktop supported in secure context', async () => {
    const full = { hasServiceWorker: true, hasPushManager: true, hasNotification: true, secureContext: true };
    assert.equal(WebPush.detectPushSupport({ ...full, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', standalone: false }).reason, 'ios_requires_home_screen');
    assert.equal(WebPush.detectPushSupport({ ...full, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', standalone: true }).supported, true);
    assert.equal(WebPush.detectPushSupport({ ...full, userAgent: 'Mozilla/5.0 (Linux; Android 14)' }).platform, 'android-pwa');
    assert.equal(WebPush.detectPushSupport({ ...full, userAgent: 'Mozilla/5.0 (Linux; Android 14)', secureContext: false }).reason, 'insecure_context');
    for (const loc of ['pt-PT', 'en', 'es-ES']) assert.match(WebPush.INDEPENDENT_ALARM_WARNING[loc], /alarm/i);
  });

  await test('Edge Function shared push module is byte-identical to src module; SW handles push + click acknowledgement', async () => {
    assert.equal(fs.readFileSync('supabase/functions/_shared/webPush.js', 'utf8'), fs.readFileSync('src/v44/notifications/webPush.js', 'utf8'));
    const sw = fs.readFileSync('app-v45/public/sw.js', 'utf8');
    assert.ok(sw.includes("addEventListener('push'") && sw.includes("addEventListener('notificationclick'"));
    assert.ok(sw.includes('UUID_RE.test(data.deliveryId)'), 'SW validates delivery id before using it in a URL');
    const fn = fs.readFileSync('supabase/functions/send-push/index.ts', 'utf8');
    assert.ok(fn.includes('payloadIsPrivacySafe(payload)'), 'dispatcher refuses non-generic payloads');
  });

  await test('Migration 0010 is additive and keeps service-role RPCs away from anon/authenticated', async () => {
    const sql = fs.readFileSync('supabase/migrations/202612100010_v50_commercial_edition.sql', 'utf8');
    assert.ok(!/\bDROP TABLE\b(?![^\n]*--)/.test(sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')), 'no destructive DROP TABLE outside rollback comments');
    for (const fn of ['nurture_admin_purge_account_data(UUID)', 'nurture_admin_record_push_result(UUID, INTEGER)', 'nurture_admin_expire_notifications()']) {
      assert.ok(sql.includes(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, authenticated;`), `${fn} revoked from authenticated`);
      assert.ok(!sql.includes(`GRANT EXECUTE ON FUNCTION public.${fn} TO authenticated`), `${fn} never granted to authenticated`);
    }
    const applied = fs.readFileSync('supabase/migrations/202612100007_v482_authz_null_hardening.sql');
    assert.ok(applied.length > 0, 'applied migration 0007 still present');
  });

  // ---------- 3. Backup & recovery ----------
  await test('Encrypted backup round-trip with manifest; tamper and wrong passphrase detected', async () => {
    const pass = 'synthetic-test-passphrase-0001';
    const snap = Backup.buildSnapshot(syntheticTables(), 'synthetic');
    const blob = Backup.encrypt(Buffer.from(JSON.stringify(snap)), pass);
    const manifest = Backup.buildManifest(snap, blob);
    assert.equal(manifest.containsPersonalData, false);
    assert.ok(!JSON.stringify(manifest).includes('Synthetic Baby'), 'manifest holds hashes and counts only');
    assert.ok(!blob.includes(Buffer.from('Synthetic Baby')), 'backup is encrypted at rest');
    assert.equal(Backup.verifyBackup(blob, manifest, pass).ok, true);
    const tampered = Buffer.from(blob); tampered[tampered.length - 5] ^= 0xff;
    assert.equal(Backup.verifyBackup(tampered, manifest, pass).ok, false);
    assert.equal(Backup.verifyBackup(blob, manifest, 'wrong-passphrase-123456').ok, false);
    assert.throws(() => Backup.encrypt(Buffer.from('x'), 'short'), /16 characters/);
  });

  await test('Isolated SQLite restoration reconciles counts, content hashes and baby/family references', async () => {
    const pass = 'synthetic-test-passphrase-0002';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurture-v50-'));
    try {
      const snap = Backup.buildSnapshot(syntheticTables(), 'synthetic');
      const { file, manifest } = Backup.writeBackup(snap, dir, pass);
      const v = Backup.verifyBackup(fs.readFileSync(file), manifest, pass);
      const target = path.join(dir, 'restore.sqlite');
      const report = await Backup.restoreToSqlite(v.snapshot, target, manifest);
      assert.equal(report.ok, true, JSON.stringify(report));
      assert.equal(report.tables.care_records.rows, 3);
      assert.equal(report.tables.care_records.contentMatch, true);
      await assert.rejects(() => Backup.restoreToSqlite(v.snapshot, target, manifest), /never overwrites/);
      await assert.rejects(() => Backup.restoreToSqlite(v.snapshot, 'postgres://prod.example/db', manifest), /never a database URL/);
      assert.throws(() => Backup.writeBackup(snap, path.join(__dirname, 'backups-should-not-be-here'), pass), /inside the Git repository/);
      // Reconciliation catches cross-family baby references
      const broken = syntheticTables();
      broken.care_records[0].family_id = 'f-other';
      assert.ok(Backup.referentialCheck(broken).some((i) => i.includes('missing family')));
      const wrongBaby = syntheticTables();
      wrongBaby.babies.push({ id: 'b-x', family_id: 'f-2', name: 'Other' });
      wrongBaby.families.push({ id: 'f-2', name: 'Other family' });
      wrongBaby.care_records[0].baby_id = 'b-x';
      assert.ok(Backup.referentialCheck(wrongBaby).some((i) => i.includes('another family')));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  // ---------- 6. Intelligence foundation ----------
  await test('Intelligence contracts reject prescriptive/diagnostic language (PT/EN/ES), missing evidence and wrong age range', async () => {
    const base = {
      id: 'x', moduleId: 'feeding_patterns', kind: 'descriptive', title: 'Feeds logged', explanation: 'Describes records only.',
      evidence: [{ source: 'user_records' }], ageRangeDays: [0, 365], confidence: 'low', requiresExternalAI: false,
    };
    assert.equal(Intelligence.validateInsight(base, { babyAgeDays: 30 }).valid, true);
    assert.ok(Intelligence.validateInsight({ ...base, explanation: 'Increase feeds to 120 ml.' }).errors.includes('prescriptive_or_diagnostic_language'));
    assert.ok(Intelligence.validateInsight({ ...base, explanation: 'Aumenta as tomas para 120 ml.' }).errors.includes('prescriptive_or_diagnostic_language'));
    assert.ok(Intelligence.validateInsight({ ...base, explanation: 'Reduce la leche de fórmula.' }).errors.includes('prescriptive_or_diagnostic_language'));
    assert.ok(Intelligence.validateInsight({ ...base, explanation: 'Baby is underweight.' }).errors.includes('prescriptive_or_diagnostic_language'));
    assert.ok(Intelligence.validateInsight({ ...base, evidence: [] }).errors.includes('missing_or_unknown_evidence'));
    assert.ok(Intelligence.validateInsight(base, { babyAgeDays: 500 }).errors.includes('outside_age_range'));
    assert.ok(Intelligence.validateInsight({ ...base, requiresExternalAI: true }).errors.includes('external_ai_without_consent'));
    const reg = Intelligence.createRegistry();
    assert.throws(() => reg.registerModule({ id: 'companion', usesExternalAI: true, analyze() { return []; } }), /External AI/);
    reg.registerModule(Intelligence.feedingIntervalSummaryModule);
    reg.registerModule({ id: 'growth_trends', analyze: () => [{ ...base, id: 'bad', moduleId: 'growth_trends', explanation: 'Baby is underweight, increase formula.' }] });
    const out = reg.run({ now: '2026-12-10T12:00:00Z', records: syntheticTables().care_records.map((r) => ({ id: r.id, type: 'feed', at: r.recorded_at })) }, { babyAgeDays: 40 });
    assert.equal(out.insights.length, 1);
    assert.equal(out.insights[0].kind, 'descriptive');
    assert.equal(out.suppressed[0].moduleId, 'growth_trends');
  });

  // ---------- 4/7. Version & hygiene ----------
  await test('Version metadata, What is New entries and live test scripts contain no credentials', async () => {
    assert.match(Version.APP_VERSION, /^[567]\.\d+\.\d+/);
    assert.ok(Array.isArray(Version.WHATS_NEW) && Version.WHATS_NEW.length >= 3);
    const liveDir = 'tests/live';
    for (const f of fs.readdirSync(liveDir)) {
      const t = fs.readFileSync(path.join(liveDir, f), 'utf8');
      assert.ok(!/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(t), `${f} contains a JWT`);
      assert.ok(!/sb_secret_|service_role\s*[:=]\s*['"]ey/.test(t), `${f} contains a service key`);
      assert.ok(!/https:\/\/[a-z0-9]{20}\.supabase\.co/.test(t), `${f} hard-codes a Supabase project URL`);
      assert.ok(!/@gmail\.com/i.test(t), `${f} contains a personal email`);
    }
  });

  console.log(`\nV5.0 commercial edition tests: ${passed} passed`);
}

function syntheticTables() {
  return {
    families: [{ id: 'f-1', name: 'Synthetic Family', created_by: 'u-1' }],
    family_memberships: [{ id: 'm-1', family_id: 'f-1', user_id: 'u-1', role: 'owner', status: 'active' }],
    babies: [{ id: 'b-1', family_id: 'f-1', name: 'Synthetic Baby', birth_raw: '2026-10-01T08:00' }],
    care_records: [
      { id: 'r-1', family_id: 'f-1', baby_id: 'b-1', record_type: 'feed', recorded_at: '2026-12-10T03:00:00Z', payload: { ml: 90 } },
      { id: 'r-2', family_id: 'f-1', baby_id: 'b-1', record_type: 'feed', recorded_at: '2026-12-10T06:10:00Z', payload: { ml: 100 } },
      { id: 'r-3', family_id: 'f-1', baby_id: 'b-1', record_type: 'feed', recorded_at: '2026-12-10T09:20:00Z', payload: { ml: 95, note: 'ação ñ 🍼' } },
    ],
    growth_measurements: [{ id: 'g-1', family_id: 'f-1', baby_id: 'b-1', weight_g: 4200 }],
    appointments: [], observations: [], caregiver_invitations: [], profiles: [], user_privacy_settings: [], notification_preferences: [],
    beta_allowlist: [{ email: 'synthetic@example.test', enabled: true }],
  };
}

run().catch((err) => { console.error(err); process.exit(1); });
