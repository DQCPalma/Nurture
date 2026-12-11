'use strict';
// Nurture V5.3 — accuracy gate, family isolation, handover, briefings, coordination and context retrieval.
const assert = require('node:assert/strict');
const fs = require('node:fs');

const Growth = require('./src/v44/intelligence/growthEngine.js');
const Sleep = require('./src/v44/intelligence/sleepEngine.js');
const Registry = require('./src/v44/intelligence/milestonesRegistry.js');
const F = require('./src/v44/family/familyEngine.js');
const B = require('./src/v44/family/briefings.js');
const C = require('./src/v44/family/contextRetrieval.js');
const Persistence = require('./src/v44/persistence/localAdapter.js');
const Sync = require('./src/v44/sync/incrementalSync.js');

const WHO = JSON.parse(fs.readFileSync('./tests/fixtures/who2006_daily_vectors.json', 'utf8'));
const CDC = JSON.parse(fs.readFileSync('./tests/fixtures/cdc_milestones_2022.json', 'utf8'));
const H = 3600000;
const NOW = Date.parse('2026-12-10T18:00:00Z');
const at = (h) => new Date(NOW + h * H).toISOString();
const LOCALES = ['pt-PT', 'en', 'es-ES'];

// Two unrelated synthetic families that share a baby name, plus a second baby in family 1.
const scope1 = { mode: 'account', userId: 'u1', familyId: 'f1', namespace: 'acct:u1:fam:f1', role: 'owner', status: 'active' };
const scope2 = { mode: 'account', userId: 'u9', familyId: 'f2', namespace: 'acct:u9:fam:f2', role: 'owner', status: 'active' };
const babies = [
  { id: 'b1', name: 'Alba', birth: '2026-10-01T08:00', sex: 'F', familyId: 'f1' },
  { id: 'b2', name: 'Rio', birth: '2026-09-01T08:00', sex: 'M', familyId: 'f1' },
  { id: 'x1', name: 'Alba', birth: '2026-10-01T08:00', sex: 'F', familyId: 'f2' },
];
const rec = (id, babyId, type, h, extra) => ({
  id, babyId, type, at: at(h), collection: type === 'observation' ? 'observations' : type === 'growth' ? 'growth_measurements' : type === 'appointment' ? 'appointments' : 'care_records',
  familyId: babyId[0] === 'x' ? 'f2' : 'f1', createdBy: 'u1', updatedBy: 'u1', revision: 1, caregiver: 'Ana', ...extra,
});
const coord = (id, babyId, h, c, extra) => rec(id, babyId, 'observation', h, { note: id, extraPayload: { coord: { v: 1, ...c } }, ...extra });
const records = [
  rec('a1', 'b1', 'feed', -2, { method: 'formula', ml: 90 }),
  rec('a2', 'b1', 'feed', -5, { method: 'breast', minutes: 15 }),
  rec('a3', 'b1', 'feed', -8, { method: 'formula', ml: 80, createdBy: 'u2', updatedBy: 'u2', caregiver: 'Rui' }),
  rec('a4', 'b1', 'diaper', -1, { diaper: 'both' }),
  rec('a5', 'b1', 'sleep', -4, { minutes: 60 }),
  rec('a6', 'b1', 'growth', -30, { weight_g: 4800 }),
  rec('a7', 'b1', 'observation', -3, { note: 'Alba stayed calm' }),
  rec('a8', 'b1', 'appointment', 48, { title: 'Checkup' }),
  rec('c1', 'b2', 'feed', -1, { method: 'formula', ml: 150 }),
  rec('z1', 'x1', 'feed', -1, { method: 'formula', ml: 999 }),
];
const liveSync = { status: 'synced', pendingCount: 0, conflictCount: 0, online: true, lastSyncedAt: at(-0.05) };
const base = { scope: scope1, babies, records, members: [{ user_id: 'u1', status: 'active' }, { user_id: 'u2', status: 'revoked' }], sync: liveSync, now: NOW, timezone: 'Europe/Lisbon', babyId: 'b1', locale: 'en' };

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  // ---------- P0 ----------
  await test('P0: interpolated WHO values stay within the disclosed error on official non-median vectors', () => {
    const metric = { wfa: 'weight', lhfa: 'length', hcfa: 'head' };
    let checked = 0;
    for (const [key, rows] of Object.entries(WHO.tables)) {
      const [ind, sex] = key.split('-');
      for (const row of rows) {
        [-3, -2, 1, 3].forEach((z, i) => {
          const value = ind === 'wfa' ? row[i + 1] * 1000 : row[i + 1];
          const r = Growth.evaluateWhoPoint(sex === 'boys' ? 'M' : 'F', metric[ind], row[0], value);
          assert.equal(r.eligible, true);
          const limit = r.approximation.maxAbsZError;
          assert.ok(Math.abs(r.z - z) <= limit + 0.0051, `${key} day ${row[0]}: ${r.z} vs ${z} (limit ${limit})`);
          checked++;
        });
      }
    }
    assert.ok(checked >= 500, `${checked} vectors`);
  });

  await test('P0: WHO age boundaries fail closed', () => {
    for (const [age, reason] of [[-1, 'age_negative_preterm'], [1900, 'beyond_who_60m']]) {
      const r = Growth.evaluateWhoPoint('F', 'weight', age, 4000);
      assert.deepEqual([r.eligible, r.reason, r.z, r.percentile], [false, reason, null, null]);
    }
  });

  await test('P0: recumbent length and standing height are converted only when posture was recorded', () => {
    const z = (days, v, p) => Growth.evaluateWhoPoint('M', 'length', days, v, p);
    assert.equal(z(730, 87).statureMode, 'recumbent_length');
    assert.equal(z(731, 87).statureMode, 'standing_height');
    assert.equal(z(800, 88).postureAssumed, true);
    assert.equal(z(800, 88).postureAdjustmentCm, 0);
    assert.equal(z(800, 88.7, 'recumbent').z, z(800, 88, 'standing').z);
    assert.equal(z(700, 86, 'standing').z, z(700, 86.7, 'recumbent').z);
  });

  await test('P0: every milestone quotes one original CDC item at the right age', () => {
    for (const m of Registry.MILESTONES) {
      assert.ok(CDC.stages[String(m.stageMonths)].includes(m.sourceText), `${m.id}: ${m.sourceText}`);
      for (const l of LOCALES) assert.ok(m.label[l]);
    }
    assert.equal(new Set(Registry.MILESTONES.map((m) => `${m.stageMonths}:${m.sourceText}`)).size, Registry.MILESTONES.length);
  });

  await test('P0: gaps between recorded sleep are never confirmed awake time', () => {
    const r = Sleep.analyzeSleep({ baby: babies[0], timezone: 'UTC', now: NOW, records: [rec('s1', 'b1', 'sleep', -6, { minutes: 60 }), rec('s2', 'b1', 'sleep', -2, { minutes: 60 })] });
    const found = [];
    (function walk(o) { if (o && typeof o === 'object') { if ('avgWakeMin' in o) found.push(o); Object.values(o).forEach(walk); } })(r);
    assert.ok(found.length > 0);
    for (const g of found) assert.deepEqual([g.confirmedAwake, g.interpretation], [false, 'gap_between_recorded_sleep']);
  });

  // ---------- P1 ----------
  await test('P1: family and baby isolation, even for babies that share a name', () => {
    const one = F.analyzeFamily(base);
    assert.deepEqual(one.babies.map((b) => b.baby.id), ['b1', 'b2']);
    assert.equal(one.babies[0].rolling24h.feeds.measuredMl, 170);
    assert.equal(one.babies[1].rolling24h.feeds.measuredMl, 150);
    assert.equal(one.excluded.otherFamily, 1);
    assert.ok(!JSON.stringify(one.timeline).includes('z1'));
    const two = F.analyzeFamily({ ...base, scope: scope2 });
    assert.deepEqual(two.babies.map((b) => b.baby.id), ['x1']);
    assert.equal(two.babies[0].rolling24h.feeds.measuredMl, 999);
  });

  await test('P1: account switching, revoked access and signed-out scopes fail closed', () => {
    const bad = [
      [{ ...scope1, userId: 'u9' }, 'namespace_mismatch'], [{ ...scope1, familyId: 'f2' }, 'namespace_mismatch'],
      [{ ...scope1, status: 'revoked' }, 'revoked'], [{ ...scope1, userId: null }, 'signed_out'], [undefined, 'no_scope'],
    ];
    for (const [scope, reason] of bad) {
      const r = F.analyzeFamily({ ...base, scope });
      assert.deepEqual([r.access.canRead, r.access.reason, r.babies.length, r.timeline.length, r.tasks.length], [false, reason, 0, 0, 0]);
      assert.equal(F.buildHandover({ ...base, scope }).available, false);
      assert.equal(B.buildBriefing({ ...base, scope }).available, false);
      assert.equal(C.retrieveContext({ ...base, scope, domains: ['feed'] }).ok, false);
      assert.equal(C.answerQuestion({ ...base, scope, question: 'last feed' }).evidenceIds.length, 0);
    }
    assert.throws(() => F.build.handover({ ...scope1, role: 'viewer' }, { babyId: 'b1', text: 'x' }), /write_not_permitted/);
    assert.equal(F.analyzeFamily({ ...base, scope: { ...scope1, role: 'viewer' } }).access.canRead, true);
  });

  await test('P1: attribution separates verified accounts, unsent records and unverified names', () => {
    const extra = [rec('p1', 'b1', 'feed', -0.1, { pending: true, revision: 0, createdBy: null, caregiver: 'Ana' }), rec('p2', 'b1', 'feed', -0.2, { createdBy: null, caregiver: 'Grandma' })];
    const by = Object.fromEntries(F.analyzeFamily({ ...base, records: [...records, ...extra] }).timeline.map((x) => [x.id, x.by]));
    assert.deepEqual([by.a1.kind, by.a1.isSelf, by.a1.name], ['verified_account', true, 'Ana']);
    assert.deepEqual([by.a3.kind, by.a3.isSelf, by.a3.membership], ['verified_account', false, 'revoked']);
    assert.equal(by.p1.kind, 'this_device_pending');
    assert.equal(by.p2.kind, 'self_declared');
    const demo = F.analyzeFamily({ ...base, scope: { mode: 'demo', namespace: 'demo' }, babies: [{ id: 'b1' }], records: [{ ...records[0], familyId: null }] });
    assert.equal(demo.timeline[0].by.kind, 'simulated');
  });

  await test('P1: freshness only claims synced after a recent, complete, real sync', () => {
    const f = (s, scope = scope1) => F.computeFreshness(scope, { ...liveSync, ...s }, NOW);
    assert.equal(f({}).state, 'synced');
    assert.equal(f({ lastSyncedAt: at(-2) }).state, 'stale');
    assert.equal(f({ lastSyncedAt: null }).state, 'never_synced');
    assert.equal(f({ online: false }).state, 'offline');
    assert.equal(f({ pendingCount: 2 }).state, 'pending');
    assert.equal(f({ conflictCount: 1, pendingCount: 2 }).state, 'conflict');
    assert.equal(f({}, { mode: 'demo', namespace: 'demo' }).state, 'simulated');
    assert.equal(f({}, { mode: 'local', namespace: 'local' }).state, 'local_only');
    for (const s of [{ lastSyncedAt: at(-2) }, { online: false }, { pendingCount: 1 }]) assert.equal(f(s).isConfirmedCurrent, false);
  });

  await test('P1: possible duplicates are flagged, never merged; the same row twice is counted once', () => {
    const r = F.analyzeFamily({ ...base, records: [...records, records[0], rec('a1b', 'b1', 'feed', -2.03, { method: 'formula', ml: 90 }), rec('c2', 'b2', 'feed', -2, { method: 'formula', ml: 90 })] });
    assert.deepEqual(r.duplicates.map((d) => d.recordIds), [['a1b', 'a1']]);
    assert.equal(r.babies[0].rolling24h.feeds.count, 4);
  });

  await test('P1: calendar days are correct across daylight-saving changes; nothing recorded is null, not zero', () => {
    for (const [now, hours] of [['2026-03-30T12:00:00Z', 23], ['2026-10-26T12:00:00Z', 25]]) {
      const d = F.dayBounds(Date.parse(now), 'Europe/Lisbon');
      assert.equal((d.startOf(0) - d.startOf(-1)) / H, hours);
    }
    const a = F.aggregate([], 0, 1);
    assert.deepEqual([a.feeds.measuredMl, a.sleep.totalMin], [null, null]);
  });

  // ---------- P2 ----------
  await test('P2: handover reports recorded facts and never a next feeding time', () => {
    const h = F.buildHandover({ ...base, hours: 12 });
    assert.equal(h.lastFeed.record.id, 'a1');
    assert.deepEqual(h.feedGapsMin, [180, 180]);
    assert.equal(h.lastSleep.endIso, at(-3));
    assert.equal(h.measurements.weight.record.id, 'a6');
    assert.deepEqual(h.appointments.map((a) => a.id), ['a8']);
    assert.ok(h.limitations.includes('unmeasured_feeds'));
    assert.ok(!/next|due|recommend/i.test(Object.keys(h).join()));
    assert.ok(F.buildHandover({ ...base, sync: { ...liveSync, online: false } }).limitations.includes('not_current'));
    assert.equal(F.buildHandover({ ...base, babyId: 'x1' }).available, false);
  });

  await test('P2/P4: notes, acknowledgements and tasks survive the server payload shape', () => {
    const rs = [
      coord('h1', 'b1', -2, { kind: 'handover' }), coord('k1', 'b1', -1, { kind: 'handover_ack', ref: 'h1' }, { createdBy: 'u2', updatedBy: 'u2' }),
      coord('t1', 'b1', -9, { kind: 'task', category: 'appointment', due: at(5) }),
      coord('e1', 'b1', -3, { kind: 'task_state', ref: 't1', done: true }), coord('e2', 'b1', -1, { kind: 'task_state', ref: 't1', done: false }),
      coord('bad', 'b2', -1, { kind: 'task_state', ref: 't1', done: true }),
    ];
    const r = F.analyzeFamily({ ...base, records: rs });
    assert.equal(r.handovers[0].acknowledgements[0].by.userId, 'u2');
    assert.deepEqual([r.tasks[0].done, r.tasks[0].stateEvents], [false, 2], 'another baby cannot change this task');
    assert.equal(r.calendar[0].items[0].id, 't1');
    assert.throws(() => F.build.task(scope1, { babyId: 'b1', text: '  ' }), /task_required/);
  });

  await test('P4: two offline caregivers complete one task; both facts survive sync with no conflict', async () => {
    const events = [];
    const server = new Map();
    const push = (user) => async (op) => {
      const key = `${op.collection}:${op.recordId}`;
      const cur = server.get(key);
      if ((cur?.revision || 0) !== Number(op.expectedRevision || 0)) return { conflict: true, server_revision: cur.revision, server_record: cur.payload };
      const payload = { ...op.payload, family_id: 'f1', created_by: cur?.payload.created_by || user, updated_by: user };
      const row = { revision: (cur?.revision || 0) + 1, payload };
      server.set(key, row);
      events.push({ seq: events.length + 1, collection: op.collection, record_id: op.recordId, record_revision: row.revision, payload });
      return { ok: true, revision: row.revision, record: payload, seq: events.length };
    };
    const pull = async (since) => ({ events: events.filter((e) => e.seq > since), next_cursor: events.length, has_more: false });
    const mk = (u) => Sync.createIncrementalSyncEngine({ persistence: Persistence.createMemoryAdapter(), namespace: `acct:${u}:fam:f1` });
    const [ana, rui] = [mk('u1'), mk('u2')];
    const put = (e, id, r) => e.mutateAndEnqueue({ collection: 'observations', recordId: id, action: 'upsert', idempotencyKey: `k-${id}-${Math.random()}`, payload: { baby_id: r.babyId, at: r.at, note: r.note, payload: r.extraPayload } });
    const scopeRui = { ...scope1, userId: 'u2', namespace: 'acct:u2:fam:f1' };

    await put(ana, 't1', F.build.task(scope1, { babyId: 'b1', text: 'Wash bottles', at: at(-3) }));
    await ana.flushOutbox(push('u1'));
    await rui.pullAll(pull);
    await put(ana, 'd1', F.build.taskState(scope1, { babyId: 'b1', ref: 't1', done: true, at: at(-1) }));
    await put(rui, 'd2', F.build.taskState(scopeRui, { babyId: 'b1', ref: 't1', done: true, at: at(-1) }));
    assert.deepEqual(rui.getPendingRecordKeys(), ['observations:d2']);
    await ana.flushOutbox(push('u1'));
    await rui.flushOutbox(push('u2'));
    await ana.pullAll(pull);
    await rui.pullAll(pull);
    for (const [e, scope] of [[ana, scope1], [rui, scopeRui]]) {
      assert.equal(e.getConflicts().length, 0);
      assert.equal(e.getPendingRecordKeys().length, 0);
      const rows = e.getActiveRecords('observations').map((r) => ({
        id: r.recordId, collection: 'observations', type: 'observation', babyId: r.payload.baby_id, at: r.payload.at, note: r.payload.note,
        revision: r.revision, familyId: r.payload.family_id, createdBy: r.payload.created_by, updatedBy: r.payload.updated_by, extraPayload: r.payload.payload,
      }));
      const t = F.analyzeFamily({ ...base, scope, records: rows }).tasks[0];
      assert.deepEqual([t.done, t.stateEvents, t.by.userId], [true, 2, 'u1']);
    }
    // A simultaneous edit of the SAME record is surfaced as a conflict, never overwritten.
    await put(ana, 't1', { babyId: 'b1', at: at(-3), note: 'Ana edit' });
    await put(rui, 't1', { babyId: 'b1', at: at(-3), note: 'Rui edit' });
    await ana.flushOutbox(push('u1'));
    await rui.flushOutbox(push('u2'));
    assert.equal(rui.getConflicts().length, 1);
    assert.equal(server.get('observations:t1').payload.note, 'Ana edit');
    // Revocation purges the device cache.
    await rui.purgeNamespaceCache();
    assert.equal(rui.getActiveRecords('observations').length, 0);
  });

  // ---------- P3 ----------
  await test('P3: briefings in three languages cite sources and stay non-prescriptive', () => {
    for (const locale of LOCALES) for (const type of B.TYPES) {
      const b = B.buildBriefing({ ...base, locale, type });
      assert.equal(b.available, true);
      assert.deepEqual(b.languageIssues, [], `${locale} ${type}`);
      assert.ok(b.sections.every((s) => s.title && s.lines.length));
      assert.ok(b.limitations.length >= 2);
      for (const s of b.sources) assert.ok(records.find((r) => r.id === s.id && r.babyId === 'b1'));
      assert.ok(!/undefined|NaN|\{\w+\}/.test(B.toShareText(b, { includeNotes: true })));
    }
    for (const [k, v] of Object.entries(B.STRINGS)) assert.ok(v.length === 3 && v.every(Boolean), k);
  });

  await test('P3: changes appear only when both periods are comparable', () => {
    const has = (rs) => /earlier period/.test(JSON.stringify(B.buildBriefing({ ...base, records: rs, type: 'daily' }).sections));
    assert.equal(has(records), false);
    assert.equal(has([...records, rec('o1', 'b1', 'feed', -30, { method: 'formula', ml: 100 })]), true);
  });

  await test('P3: shared text excludes name, caregivers and notes unless chosen', () => {
    const b = B.buildBriefing({ ...base, type: 'daily' });
    assert.ok(!/Alba|Ana|Rui|stayed calm/.test(B.toShareText(b)));
    assert.match(B.toShareText(b, { includeName: true }), /Alba/);
    assert.match(B.toShareText(b, { includeNotes: true }), /stayed calm/);
  });

  // ---------- P6 ----------
  await test('P6: context is scoped, minimised, windowed and cites evidence', () => {
    const r = C.retrieveContext({ ...base, domains: ['feed', 'observation'], hours: 6 });
    assert.deepEqual(r.evidenceIds, ['a1', 'a7', 'a2']);
    assert.ok(!/Alba|Ana|2026-10-01|stayed calm/.test(JSON.stringify(r)));
    assert.equal(C.retrieveContext({ ...base, babyId: 'x1', domains: ['feed'] }).reason, 'baby_not_in_family');
    assert.equal(C.retrieveContext({ ...base, domains: [] }).reason, 'no_domain_requested');
    assert.equal(C.retrieveContext({ ...base, domains: ['feed'], hours: 24 * 400 }).reason, 'window_too_large');
  });

  await test('P6: external AI is off by default and refused even with consent', () => {
    assert.equal(C.createConsent().externalAi, false);
    const ask = (consent, scope = scope1) => C.retrieveContext({ ...base, scope, domains: ['feed'], destination: 'external', consent }).reason;
    assert.equal(ask(C.createConsent()), 'external_ai_consent_missing');
    assert.throws(() => C.grantExternalAiConsent(scope1, {}), /explicit_consent_required/);
    const granted = C.grantExternalAiConsent(scope1, { explicit: true, version: C.CONSENT_VERSION }, NOW);
    assert.equal(ask(granted), 'external_ai_not_available');
    assert.equal(ask(granted, scope2), 'external_ai_consent_missing');
    const src = ['familyEngine', 'briefings', 'contextRetrieval'].map((f) => fs.readFileSync(`./src/v44/family/${f}.js`, 'utf8')).join('');
    assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|https?:\/\//.test(src));
  });

  await test('P6: deterministic answers in three languages; care advice is declined', () => {
    const q = (locale, question) => C.answerQuestion({ ...base, locale, question });
    const cases = {
      last_feed: ['Quando foi a última toma?', 'When was the last feed?', '¿Cuándo fue la última toma?'],
      intake_total: ['Quanto leite bebeu hoje?', 'How much milk did she drink?', '¿Cuánta leche ha bebido?'],
      sleep_total: ['Quanto dormiu?', 'How much sleep was recorded?', '¿Cuánto ha dormido?'],
      diaper_count: ['Quantas fraldas?', 'How many diapers?', '¿Cuántos pañales?'],
      weight: ['Qual é o peso?', 'What is the weight?', '¿Cuál es el peso?'],
      next_appointment: ['Quando é a consulta?', 'When is the appointment?', '¿Cuándo es la cita?'],
    };
    for (const [intent, qs] of Object.entries(cases)) qs.forEach((text, i) => {
      const a = q(LOCALES[i], text);
      assert.deepEqual([a.intent, a.generativeAi], [intent, false], text);
      assert.ok(a.evidenceIds.length > 0 && !/undefined|\{/.test(a.answer), text);
    });
    for (const [l, text] of [['pt-PT', 'Quando deve ser a próxima toma?'], ['en', 'When should the next feed be?'], ['es-ES', '¿Debo despertar al bebé?']]) {
      assert.equal(q(l, text).intent, 'care_guidance', text);
    }
    assert.equal(q('en', 'Tell me a story').supported, false);
  });

  await test('UI strings: every key used by the hub exists in PT-PT, EN and ES', () => {
    const table = fs.readFileSync('./app-v45/src/lib/familyStrings.ts', 'utf8');
    const rows = [...table.matchAll(/^ {2}(fh_\w+): \[(.*)\],$/gm)];
    const keys = new Set(rows.map((m) => m[1]));
    assert.equal(rows.length, (table.match(/^ {2}fh_/gm) || []).length);
    const ui = ['components/FamilyHub.tsx', 'components/QuickLogSheet.tsx', 'App.tsx'].map((f) => fs.readFileSync(`./app-v45/src/${f}`, 'utf8')).join('\n');
    for (const m of ui.matchAll(/'(fh_[a-z0-9_]+)'/g)) assert.ok(keys.has(m[1]), m[1]);
    for (const s of ['synced', 'simulated', 'local_only', 'offline', 'pending', 'conflict', 'never_synced', 'stale', 'no_access']) assert.ok(keys.has(`fh_fresh_${s}`) && keys.has(`fh_sub_${s}`), s);
    for (const s of ['records_only', 'no_recent_records', 'unmeasured_feeds', 'possible_duplicates', 'this_device_only', 'simulated', 'not_current']) assert.ok(keys.has(`fh_lim_${s}`), s);
  });

  console.log(`\nV5.3 Family Intelligence: ${passed} tests passed`);
}
run().catch((e) => { console.error('FAIL:', e); process.exit(1); });
