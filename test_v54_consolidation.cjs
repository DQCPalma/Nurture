'use strict';
// Nurture V5.4 — consolidation gate: authorization, coordination integrity, reconciled totals, release metadata.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const Version = require('./src/v44/version.js');
const N = require('./src/v44/intelligence/nutritionEngine.js');
const S = require('./src/v44/intelligence/sleepEngine.js');
const Dp = require('./src/v44/intelligence/diaperEngine.js');
const F = require('./src/v44/family/familyEngine.js');
const B = require('./src/v44/family/briefings.js');
const C = require('./src/v44/family/contextRetrieval.js');
const M = require('./src/v44/sync/recordMapping.js');
const Persistence = require('./src/v44/persistence/localAdapter.js');
const Sync = require('./src/v44/sync/incrementalSync.js');

const H = 3600000;
const NOW = Date.parse('2026-12-10T18:00:00Z');
const at = (h) => new Date(NOW - h * H).toISOString();
const TZ = 'Europe/Lisbon';
const baby = { id: 'b1', name: 'Synthetic', birth: '2026-10-01T08:00', sex: 'F' };
const acct = (over) => ({ mode: 'account', userId: 'u1', familyId: 'f1', namespace: 'acct:u1:fam:f1', role: 'caregiver', status: 'active', ...over });

async function run() {
  let passed = 0;
  async function test(name, fn) { await fn(); passed++; console.log('PASS:', name); }

  // ---------- Authorization ----------
  await test('Roles fail closed: unknown, missing, malformed or revoked roles get no access', () => {
    for (const role of [undefined, null, '', 'superuser', 'Owner', 'viewer ', 42]) {
      const a = F.resolveAccess(acct({ role }));
      assert.deepEqual([a.canRead, a.canWrite, a.reason], [false, false, 'unknown_role'], String(role));
    }
    for (const status of [undefined, 'pending', 'expired']) assert.equal(F.resolveAccess(acct({ status })).reason, 'unknown_membership');
    assert.equal(F.resolveAccess(acct({ status: 'revoked', role: 'owner' })).canRead, false);
    for (const role of ['owner', 'admin', 'caregiver']) assert.equal(F.resolveAccess(acct({ role })).canWrite, true);
    assert.deepEqual(F.resolveAccess(acct({ role: 'viewer' })), { canRead: true, canWrite: false, reason: 'viewer', confirmed: true });
    const empty = F.analyzeFamily({ scope: acct({ role: 'superuser' }), babies: [baby], records: [{ id: 'x', babyId: 'b1', type: 'feed', at: at(1) }] });
    assert.deepEqual([empty.babies.length, empty.timeline.length], [0, 0]);
  });

  await test('Cached offline membership is usable but never shown as confirmed or current', () => {
    const a = F.resolveAccess(acct({ status: 'cached' }));
    assert.deepEqual([a.canRead, a.canWrite, a.confirmed, a.reason], [true, true, false, 'membership_unconfirmed']);
    const fresh = { status: 'synced', pendingCount: 0, conflictCount: 0, online: true, lastSyncedAt: at(0.01) };
    assert.equal(F.computeFreshness(acct({ status: 'cached' }), fresh, NOW).state, 'access_unconfirmed');
    assert.equal(F.computeFreshness(acct(), fresh, NOW).state, 'synced');
  });

  await test('A failed or incomplete sync is never described as current', () => {
    const ok = { pendingCount: 0, conflictCount: 0, online: true, lastSyncedAt: at(0.01) };
    for (const [status, state] of [['partial', 'pending'], ['error', 'stale'], ['offline', 'offline']]) {
      const f = F.computeFreshness(acct(), { ...ok, status }, NOW);
      assert.deepEqual([f.state, f.isConfirmedCurrent], [state, false], status);
    }
    const app = fs.readFileSync('./app-v45/src/App.tsx', 'utf8');
    assert.match(app, /const complete = out\?\.pushRes && !out\.pushRes\.skippedBusy && out\.pushRes\.remaining === 0 && !out\.pushRes\.conflicts;\s+if \(complete\)/);
  });

  await test('Every app write path checks the same access rule', () => {
    const app = fs.readFileSync('./app-v45/src/App.tsx', 'utf8');
    assert.ok(!/familyScope\.role === 'viewer'/.test(app));
    assert.ok((app.match(/FamilyEngine\.resolveAccess\(familyScope\)\.canWrite/g) || []).length >= 3);
    assert.match(app, /status: membershipConfirmed \? 'active' : 'cached'/);
  });

  // ---------- Coordination integrity ----------
  await test('Coordination payloads are validated; malformed ones degrade to plain notes', () => {
    const bad = [
      { kind: 'task', due: 'not a date' }, { kind: 'handover_ack' }, { kind: 'handover_ack', ref: '../x' },
      { kind: 'task_state', ref: 't1' }, { kind: 'task_state', ref: 't1', done: 'yes' }, { kind: 'shift' }, 'task', null,
    ];
    for (const c of bad) assert.equal(F.validateCoord(c), null, JSON.stringify(c));
    assert.deepEqual(F.validateCoord({ kind: 'task', category: 'weird', extra: 1 }), { v: 1, kind: 'task', due: null, category: 'other' });
    assert.throws(() => F.build.acknowledge(acct(), { babyId: 'b1', ref: '' }), /invalid_coordination/);
    const r = F.analyzeFamily({ scope: acct(), babies: [baby], records: [
      { id: 'o1', babyId: 'b1', type: 'observation', at: at(1), note: 'x', extraPayload: { coord: { kind: 'task', due: 'garbage' } } },
    ] });
    assert.deepEqual([r.tasks.length, r.timeline[0].coord], [0, null]);
  });

  await test('References: stray acknowledgements and task events before the task are ignored', () => {
    const rec = (id, h, c) => ({ id, babyId: 'b1', type: 'observation', at: at(h), note: '', extraPayload: { coord: c } });
    const r = F.analyzeFamily({ scope: acct(), babies: [baby], records: [
      rec('t1', 5, { kind: 'task' }),
      rec('early', 6, { kind: 'task_state', ref: 't1', done: true }),
      rec('ack-task', 4, { kind: 'handover_ack', ref: 't1' }),
      rec('orphan', 4, { kind: 'task_state', ref: 'missing', done: true }),
    ] });
    assert.deepEqual([r.tasks[0].done, r.tasks[0].stateEvents, r.handovers.length], [false, 0, 0]);
  });

  await test('Coordination survives an edit by an older client (note prefix), and never shows the prefix', () => {
    const scope = acct();
    for (const rec of [
      F.build.task(scope, { babyId: 'b1', text: 'Buy diapers', due: at(-5), category: 'appointment', at: at(2) }),
      F.build.taskState(scope, { babyId: 'b1', ref: 't-1', done: false, at: at(1) }),
      F.build.acknowledge(scope, { babyId: 'b1', ref: 'h-1', label: 'Read' }),
      F.build.handover(scope, { babyId: 'b1', text: '[nurture:task] typed by a person' }),
    ]) {
      const oldEdit = { ...rec, extraPayload: undefined };
      assert.deepEqual(F.readCoord(oldEdit), F.readCoord(rec));
      assert.ok(!F.noteText(rec.note).startsWith('[nurture:'), rec.note);
    }
    const h = F.build.handover(scope, { babyId: 'b1', text: 'Coat on chair' });
    assert.equal(F.analyzeFamily({ scope, babies: [baby], records: [{ id: 'h', ...h }] }).handovers[0].text, 'Coat on chair');
    const helpers = fs.readFileSync('./app-v45/src/lib/nurtureHelpers.ts', 'utf8');
    assert.match(helpers, /replace\(\/\^\\\[nurture:/);
  });

  await test('Old client removing or replacing the prefix: the text is kept, the task is not — hence the release gate', () => {
    const scope = acct();
    const task = { id: 't', ...F.build.task(scope, { babyId: 'b1', text: 'Buy diapers', at: at(2) }) };
    const edits = {
      kept: { ...task, extraPayload: undefined, note: `${task.note} (edited)` },
      removed: { ...task, extraPayload: undefined, note: 'Buy diapers (edited)' },
      replaced: { ...task, extraPayload: undefined, note: '[nurture:handover] Buy diapers' },
    };
    const tasks = (r) => F.analyzeFamily({ scope, babies: [baby], records: [r] }).tasks.length;
    assert.equal(tasks(edits.kept), 1);
    assert.equal(tasks(edits.removed), 0, 'metadata lost: becomes a plain note');
    assert.equal(F.isCaregiverNote(edits.removed), true);
    assert.equal(F.noteText(edits.removed.note), 'Buy diapers (edited)', 'text preserved');
    assert.equal(tasks(edits.replaced), 0, 'a rewritten prefix changes the meaning, so writes are gated');
    const app = fs.readFileSync('./app-v45/src/App.tsx', 'utf8');
    const hub = fs.readFileSync('./app-v45/src/components/FamilyHub.tsx', 'utf8');
    assert.match(app, /SHARED_COORDINATION_ENABLED = import\.meta\.env\.VITE_SHARED_COORDINATION === '1'/);
    assert.match(app, /coordinationEnabled=\{familyScope\.mode !== 'account' \|\| SHARED_COORDINATION_ENABLED\}/);
    assert.equal((hub.match(/\{coordWrite && /g) || []).length, 4, 'note form, read confirmation, task form, task actions');
  });

  // ---------- Persistence shape ----------
  await test('Length posture and coordination survive create, edit, reload and the server payload shape', async () => {
    const store = Persistence.createMemoryAdapter();
    const e = Sync.createIncrementalSyncEngine({ persistence: store, namespace: 'local' });
    const growth = { collection: 'growth_measurements', babyId: 'b1', type: 'growth', at: at(3), length_cm: 55, extraPayload: { length_posture: 'recumbent' } };
    await e.mutateAndEnqueue({ collection: growth.collection, recordId: 'g1', action: 'upsert', payload: M.buildRecordPayload(growth, 'Ana'), idempotencyKey: 'k1' });
    const g = M.mapEngineRecords(e).records[0];
    await e.mutateAndEnqueue({ collection: g.collection, recordId: 'g1', action: 'upsert', expectedRevision: g.revision,
      payload: M.buildRecordPayload({ ...g, length_cm: 56, extraPayload: { ...g.extraPayload, length_posture: 'standing' } }, 'Ana'), idempotencyKey: 'k2' });
    const reloaded = Sync.createIncrementalSyncEngine({ persistence: store, namespace: 'local' });
    await reloaded.hydrate();
    assert.deepEqual(['length_cm', 'length_posture'].map((k) => M.mapEngineRecords(reloaded).records[0][k]), [56, 'standing']);
    // Server row shape: typed columns + nested payload only.
    const serverRow = (payload, extra) => ({ recordId: 'x', revision: 3, payload: { ...extra, payload: payload.payload } });
    const p = M.buildRecordPayload({ ...growth, length_cm: 55 }, 'Ana');
    const mapped = M.mapRecord('growth_measurements', serverRow(p, { baby_id: 'b1', measured_at: growth.at, length_cm: 55, family_id: 'f1', created_by: 'u1' }), new Set());
    assert.deepEqual([mapped.length_posture, mapped.type, mapped.familyId], ['recumbent', 'growth', 'f1']);
    assert.equal(M.mapRecord('growth_measurements', { recordId: 'y', payload: { payload: { length_posture: 'sideways' } } }, new Set()).length_posture, null);
  });

  await test('Every app path that writes records uses the shared payload builder', () => {
    const app = fs.readFileSync('./app-v45/src/App.tsx', 'utf8');
    assert.ok((app.match(/RecordMapping\.buildRecordPayload\(/g) || []).length >= 3, 'save, demo seed and family transfer');
    assert.ok(!/payload: \{ baby_id: r\.babyId, record_type: r\.type/.test(app), 'old hand-built transfer payload removed');
  });

  await test('Imported V4.3 growth posture is kept (legacy `length_posture` or nested payload)', () => {
    const imported = M.mapRecord('growth_measurements', { recordId: 'i', revision: 1, payload: { baby_id: 'b1', measured_at: at(5), length_cm: 60, payload: { length_posture: 'standing', length: 60 } } }, new Set());
    assert.equal(imported.length_posture, 'standing');
  });

  // ---------- Reconciled totals ----------
  const recs = [
    { id: 'edgeIn', type: 'feed', at: at(24), method: 'formula', ml: 50 },
    { id: 'edgeOut', type: 'feed', at: new Date(NOW - 24 * H - 1).toISOString(), method: 'formula', ml: 70 },
    { id: 'zero', type: 'feed', at: at(3), method: 'formula', ml: 0 },
    { id: 'br', type: 'feed', at: at(5), method: 'breast', minutes: 12, diaper: 'unknown' },
    { id: 'brw', type: 'feed', at: at(6), method: 'breast', minutes: 12, diaper: 'wet' },
    { id: 'legacy', type: 'feed', at: at(7), method: 'formula', ml: 80, pee: 'yes', poo: 'little' },
    { id: 'fut', type: 'feed', at: at(-2), method: 'formula', ml: 100 },
    { id: 'bad', type: 'feed', at: 'nope', method: 'formula', ml: 100 },
    { id: 'other', babyId: 'b2', type: 'feed', at: at(1), method: 'formula', ml: 999 },
    { id: 's1', type: 'sleep', at: at(25), minutes: 120 },
    { id: 's2', type: 'sleep', at: at(10), minutes: 90 }, { id: 's3', type: 'sleep', at: at(9.5), minutes: 60 },
    { id: 's4', type: 'sleep', at: at(0.5), minutes: 120 },
    { id: 'd1', type: 'diaper', at: at(2), diaper: 'unknown' }, { id: 'd2', type: 'diaper', at: at(1), diaper: 'dirty' },
    { id: 'now', type: 'feed', at: at(0), method: 'formula', ml: 30 },
    { id: 'task', type: 'observation', at: at(1), note: '[nurture:task cat=care] x' },
  ].map((r) => ({ babyId: 'b1', ...r }));

  await test('Nutrition, sleep and diaper dashboards, family views, briefings and answers report the same 24 h totals', () => {
    const n = N.analyzeNutrition({ baby, records: recs, now: NOW, timezone: TZ }).rolling24h;
    const s = S.analyzeSleep({ baby, records: recs, now: NOW, timezone: TZ }).rolling24h;
    const d = Dp.analyzeDiapers({ baby, records: recs, now: NOW, timezone: TZ }).rolling24h;
    const scope = { mode: 'local', namespace: 'local' };
    const f = F.analyzeFamily({ scope, babies: [baby], records: recs, now: NOW, timezone: TZ }).babies[0].rolling24h;
    const h = F.buildHandover({ scope, babies: [baby], records: recs, now: NOW, timezone: TZ, babyId: 'b1', hours: 24 }).totals;
    for (const x of [f, h]) {
      assert.deepEqual([x.feeds.count, x.feeds.measuredMl, x.feeds.unmeasuredCount], [n.feedCount, n.totalMl, n.unmeasuredFeedCount]);
      assert.deepEqual([x.sleep.totalMin, x.sleep.episodes], [s.totalMin, s.episodeCount]);
      assert.deepEqual([x.diapers.count, x.diapers.wet, x.diapers.dirty, x.diapers.unknown], [d.totalChanges, d.totalWet, d.totalDirty, d.unknownCount]);
      assert.deepEqual([...x.diapers.recordIds].sort(), [...d.recordIds].sort());
    }
    const b = B.buildBriefing({ scope, babies: [baby], records: recs, now: NOW, timezone: TZ, babyId: 'b1', locale: 'en', type: 'daily' });
    const text = JSON.stringify(b.sections);
    assert.match(text, new RegExp(`Feeds recorded: ${n.feedCount}\\b`));
    assert.match(text, new RegExp(`Measured volume: ${n.totalMl} ml`));
    assert.match(text, new RegExp(`Diapers recorded: ${d.totalChanges} · wet: ${d.totalWet} · dirty: ${d.totalDirty}`));
    const a = C.answerQuestion({ scope, babies: [baby], records: recs, now: NOW, timezone: TZ, babyId: 'b1', locale: 'en', question: 'How many feeds?' });
    assert.match(a.answer, new RegExp(`: ${n.feedCount}\\.`));
    assert.equal(n.feedCount, 5, 'edge at exactly 24 h, observed zero and future records handled once');
    assert.equal(d.totalChanges, 4, 'a feed marked "not recorded" is not a diaper change');
  });

  await test('Calendar-day totals agree between the nutrition dashboard and the family overview', () => {
    const n = N.analyzeNutrition({ baby, records: recs, now: NOW, timezone: TZ });
    const today = n.calendarToday;
    const f = F.analyzeFamily({ scope: { mode: 'local', namespace: 'local' }, babies: [baby], records: recs, now: NOW, timezone: TZ }).babies[0].today;
    assert.deepEqual([f.feeds.count, f.feeds.measuredMl], [today.feedCount, today.totalMl]);
  });

  // ---------- Release metadata ----------
  await test('Version, service-worker cache, precache manifest and changelog agree', () => {
    const v = Version.APP_VERSION;
    assert.match(v, /^[567]\.\d+\.\d+-rc\.\d+$/);
    assert.ok(fs.readFileSync('./app-v45/public/sw.js', 'utf8').includes(`CACHE_NAME = \`\${CACHE_PREFIX}v${v}\``));
    assert.match(fs.readFileSync('./app-v45/vite.config.ts', 'utf8'), /version: APP_VERSION/);
    assert.ok(fs.readFileSync('./CHANGELOG.md', 'utf8').includes(`## ${v}`));
    assert.equal(Version.CANONICAL_IDB_NAME, 'nurture-universal-local', 'local database name unchanged: no data move on upgrade');
  });

  await test('Every UI translation key exists in PT-PT, EN and ES, with no hard-coded Portuguese toasts left', () => {
    const table = fs.readFileSync('./app-v45/src/lib/familyStrings.ts', 'utf8');
    const keys = new Set([...table.matchAll(/^ {2}([a-z0-9_]+): \[/gm)].map((m) => m[1]));
    const i18n = fs.readFileSync('./app-v45/src/lib/i18n.ts', 'utf8');
    const dict = (loc) => {
      const start = i18n.search(new RegExp(`\\n\\s*'?${loc.replace('-', '\\-')}'?: \\{`));
      let i = i18n.indexOf('{', start) + 1; let depth = 1; const from = i;
      while (depth) { const c = i18n[i++]; if (c === '{') depth++; else if (c === '}') depth--; }
      return new Set([...i18n.slice(from, i).matchAll(/^\s{4}([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
    };
    const [pt, en, es] = ['pt-PT', 'en', 'es-ES'].map(dict);
    assert.deepEqual([[...pt].filter((k) => !en.has(k)), [...pt].filter((k) => !es.has(k))], [[], []]);
    const ui = ['App.tsx', 'components/FamilyHub.tsx', 'components/QuickLogSheet.tsx', 'components/GrowthDevelopmentHub.tsx', 'components/ParityTools.tsx']
      .map((f) => fs.readFileSync(`./app-v45/src/${f}`, 'utf8')).join('\n');
    for (const m of ui.matchAll(/\bt\('([a-z0-9_]+)'\)/g)) assert.ok(keys.has(m[1]) || pt.has(m[1]), m[1]);
    assert.ok(!/showToast\('[A-ZÀ-ú]/.test(ui) && !/aria-label="[A-ZÀ-ú]/.test(ui));
  });

  // ---------- Performance ----------
  await test('Three years of history for two babies stays fast in every engine', () => {
    const big = [];
    const start = NOW - 3 * 365 * 24 * H;
    for (const b of ['b1', 'b2']) for (let t = start, i = 0; t < NOW; t += 2.5 * H, i++) {
      big.push({ id: `${b}f${i}`, babyId: b, type: 'feed', at: new Date(t).toISOString(), method: 'formula', ml: 90 + (i % 5) * 10, diaper: i % 3 ? 'wet' : undefined });
      if (i % 4 === 0) big.push({ id: `${b}s${i}`, babyId: b, type: 'sleep', at: new Date(t + H).toISOString(), minutes: 70 });
    }
    const babies = [baby, { ...baby, id: 'b2' }];
    const scope = { mode: 'local', namespace: 'local' };
    const t0 = Date.now();
    F.analyzeFamily({ scope, babies, records: big, now: NOW, timezone: TZ });
    B.buildBriefing({ scope, babies, records: big, now: NOW, timezone: TZ, babyId: 'b1', type: 'weekly' });
    N.analyzeNutrition({ baby, records: big, now: NOW, timezone: TZ });
    S.analyzeSleep({ baby, records: big, now: NOW, timezone: TZ });
    const ms = Date.now() - t0;
    console.log(`      ${big.length} records: ${ms} ms`);
    assert.ok(ms < 8000, `${ms} ms`);
  });

  await test('Native Android versionName matches release-manifest.json, versionCode > 40312, and debug uses .rc suffix', () => {
    const manifest = JSON.parse(fs.readFileSync('./release-manifest.json', 'utf8'));
    const mobilePkg = JSON.parse(fs.readFileSync('./native/mobile/package.json', 'utf8'));
    const patchScript = fs.readFileSync('./native/mobile/patch-android.mjs', 'utf8');
    assert.equal(mobilePkg.version, manifest.version, `native/mobile/package.json (${mobilePkg.version}) must match release-manifest.json (${manifest.version})`);
    assert.ok(mobilePkg.scripts['android:sync:universal'].includes('patch-android.mjs'), 'android:sync:universal must run patch-android.mjs');
    const [ma, mi, pa] = mobilePkg.version.split('-')[0].split('.').map((n) => parseInt(n, 10));
    const rcMatch = /-rc\.(\d+)$/.exec(manifest.version);
    const rcOffset = rcMatch ? Math.max(0, parseInt(rcMatch[1], 10) - 1) : 0;
    const expectedCode = ma * 10000 + mi * 100 + pa + rcOffset;
    assert.ok(Number.isInteger(expectedCode) && expectedCode > 40312, `Computed Android versionCode (${expectedCode}) must be > 40312`);
    assert.ok(patchScript.includes('applicationIdSuffix ".rc"'), 'patch-android.mjs must configure debug applicationIdSuffix ".rc"');
    const gradlePath = './native/mobile/android/app/build.gradle';
    if (fs.existsSync(gradlePath)) {
      const gradle = fs.readFileSync(gradlePath, 'utf8');
      const vnMatch = gradle.match(/versionName\s+"([^"]+)"/);
      const vcMatch = gradle.match(/versionCode\s+(\d+)/);
      const appIdMatch = gradle.match(/applicationId\s+"([^"]+)"/);
      assert.ok(vnMatch && vcMatch && appIdMatch, 'build.gradle must declare versionName, versionCode, and applicationId');
      assert.equal(vnMatch[1], manifest.version, `Android versionName (${vnMatch[1]}) must match release-manifest.json (${manifest.version})`);
      assert.equal(Number(vcMatch[1]), expectedCode, `Android versionCode (${vcMatch[1]}) must equal ${expectedCode}`);
      assert.equal(appIdMatch[1], 'pt.francisco.babycare', 'Release applicationId must remain pt.francisco.babycare');
      assert.match(gradle, /debug\s*\{[\s\S]*?applicationIdSuffix\s+"\.rc"/, 'Debug buildType must use applicationIdSuffix ".rc"');
    }
  });

  await test('Windows RC identity is strictly isolated from production Nurture (appId, productName, userData, shortcut, updater cache)', () => {
    const winPkg = JSON.parse(fs.readFileSync('./native/windows/package.json', 'utf8'));
    const prodCfg = JSON.parse(fs.readFileSync('./native/windows/electron-builder.prod.json', 'utf8'));
    const winMain = fs.readFileSync('./native/windows/main.cjs', 'utf8');
    assert.equal(prodCfg.appId, 'pt.francisco.babycare', 'Production config must preserve pt.francisco.babycare');
    assert.equal(prodCfg.productName, 'Nurture', 'Production config must preserve Nurture');
    if (/-rc/i.test(winPkg.version)) {
      assert.equal(winPkg.name, 'nurture-babycare-rc', 'Windows RC package name must isolate updaterCacheDirName from nurture-babycare-updater');
      assert.notEqual(winPkg.build.appId, prodCfg.appId, 'Windows RC appId must not match production');
      assert.equal(winPkg.build.appId, 'pt.francisco.babycare.rc');
      assert.notEqual(winPkg.build.productName, prodCfg.productName, 'Windows RC productName must not match production');
      assert.equal(winPkg.build.productName, 'Nurture RC');
      assert.equal(winPkg.build.nsis.shortcutName, 'Nurture RC');
      assert.deepEqual(winPkg.build.publish, [], 'Windows RC must not publish/point to production GitHub releases');
      assert.ok(winMain.includes("app.setPath('userData',path.join(app.getPath('appData'),'Nurture RC'))"), 'Windows RC main.cjs must isolate userData to Nurture RC');
      assert.ok(winMain.includes("if(IS_RC)return {current:app.getVersion()"), 'Windows RC main.cjs must disable auto-update checks');
    }
  });

  console.log(`\nV5.4 consolidation: ${passed} tests passed`);
}
run().catch((e) => { console.error('FAIL:', e); process.exit(1); });
