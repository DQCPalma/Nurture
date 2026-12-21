'use strict';
// Nurture V5.1 — Nutrition & Feeding Intelligence unit, clinical-safety, DST & data-integrity tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Version = require('./src/v44/version.js');
const SupabaseCloud = require('./src/v44/cloud/supabaseAdapter.js');
const Persistence = require('./src/v44/persistence/localAdapter.js');
const IncrementalSync = require('./src/v44/sync/incrementalSync.js');
const Contracts = require('./src/v44/intelligence/contracts.js');
const NutritionEngine = require('./src/v44/intelligence/nutritionEngine.js');
const NutritionKnowledge = require('./src/v44/intelligence/nutritionKnowledge.js');
const NutritionInsights = require('./src/v44/intelligence/nutritionInsights.js');

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  // ---------- P0: Version, preview isolation & outbox preservation ----------
  await test('V5.1.0-rc.1 version metadata & synthetic preview structurally blocks cloud access', async () => {
    assert.match(Version.APP_VERSION, /^(5\.[1-9]|[67]\.\d+)\.\d+/);
    let fetchCalled = false;
    const blockedCloud = SupabaseCloud.createSupabaseCloudAdapter({
      url: 'https://prod-example.supabase.co',
      anonKey: 'public-anon-key-should-be-ignored',
      syntheticOnly: true,
      fetch: async () => {
        fetchCalled = true;
        return { ok: true, status: 200, text: async () => '{}' };
      },
    });
    assert.equal(blockedCloud.isConfigured(), false);
    await assert.rejects(() => blockedCloud.signUp('a@example.test', 'pw'), /not configured/i);
    assert.equal(fetchCalled, false, 'syntheticOnly adapter must never invoke fetch');
  });

  await test('Pending legitimate outbox operations remain preserved across clearLocalRecords while wipe tombstones stay blocked', async () => {
    const store = Persistence.createMemoryAdapter();
    const sync = IncrementalSync.createIncrementalSyncEngine({ persistence: store, namespace: 'acct:u1:fam:f1' });
    await sync.mutateAndEnqueue({
      collection: 'care_records',
      recordId: 'r-legit-1',
      action: 'upsert',
      payload: { ml: 110, type: 'feed' },
      idempotencyKey: 'op-legit-1',
    });
    await sync.mutateAndEnqueue({
      collection: 'care_records',
      recordId: 'r-legit-del',
      action: 'delete',
      payload: {},
      idempotencyKey: 'op-legit-del-1',
    });
    // Legacy wipe tombstone in outbox must never be sent
    sync.enqueue({
      collection: 'care_records',
      recordId: 'r-shared-victim',
      action: 'delete',
      payload: {},
      idempotencyKey: 'wipe-1700000000-r-shared-victim',
    });
    await sync.clearLocalRecords();
    assert.equal(sync.getActiveRecords('care_records').length, 0);
    assert.equal(sync.getSnapshot().pendingOutboxCount, 3);

    const sent = [];
    const res = await sync.flushOutbox(async (op) => {
      sent.push(op.idempotencyKey);
      return { ok: true, revision: 2, seq: sent.length };
    });
    assert.deepEqual(sent, ['op-legit-1', 'op-legit-del-1']);
    assert.equal(res.acknowledged, 2);
    assert.equal(res.remaining, 1, 'only quarantined wipe tombstone remains unsent');
  });

  // ---------- P1: Newborn scenario ----------
  await test('Newborn scenario: rolling 24h vs calendar day, intervals, ml/kg & day/night split', async () => {
    const now = '2026-12-10T14:00:00Z';
    const baby = { id: 'b-newborn', name: 'Newborn Synth', birth: '2026-12-05T08:00:00Z', sex: 'F', gestation: '39', feeding: 'formula' };
    const records = [
      // Yesterday afternoon (inside rolling 24h, outside calendar today)
      { id: 'f1', babyId: 'b-newborn', type: 'feed', at: '2026-12-09T16:00:00Z', method: 'formula', ml: 60 },
      { id: 'f2', babyId: 'b-newborn', type: 'feed', at: '2026-12-09T19:00:00Z', method: 'formula', ml: 65 },
      { id: 'f3', babyId: 'b-newborn', type: 'feed', at: '2026-12-09T22:00:00Z', method: 'formula', ml: 60 },
      // Today (inside both rolling 24h and calendar today)
      { id: 'f4', babyId: 'b-newborn', type: 'feed', at: '2026-12-10T01:30:00Z', method: 'formula', ml: 55 },
      { id: 'f5', babyId: 'b-newborn', type: 'feed', at: '2026-12-10T05:00:00Z', method: 'formula', ml: 60 },
      { id: 'f6', babyId: 'b-newborn', type: 'feed', at: '2026-12-10T08:30:00Z', method: 'formula', ml: 65 },
      { id: 'f7', babyId: 'b-newborn', type: 'feed', at: '2026-12-10T12:00:00Z', method: 'formula', ml: 70 },
      { id: 'w1', babyId: 'b-newborn', type: 'growth', at: '2026-12-09T10:00:00Z', weight_g: 3200 },
    ];

    const report = NutritionEngine.analyzeNutrition({ baby, records, now, timezone: 'UTC' });
    assert.equal(report.age.chronologicalAgeDays, 5);
    assert.equal(report.age.isPreterm, false);
    assert.equal(report.age.correctedAgeDays, null);
    assert.equal(report.rolling24h.feedCount, 7);
    assert.equal(report.rolling24h.totalMl, 435);
    assert.equal(report.rolling24h.mlPerKg, 135.9); // 435 / 3.2
    assert.equal(report.calendarToday.feedCount, 4);
    assert.equal(report.calendarToday.totalMl, 250);
    assert.equal(report.calendarToday.isPartialDay, true);
    assert.equal(report.calendarToday.elapsedHours, 14);
    // Day (07-19) vs Night (20-06): f1(16),f2(19),f6(08),f7(12) = 4 day; f3(22),f4(01),f5(05) = 3 night
    assert.equal(report.rolling24h.dayFeeds, 4);
    assert.equal(report.rolling24h.nightFeeds, 3);
    assert.ok(report.rolling24h.avgIntervalMin >= 195 && report.rolling24h.avgIntervalMin <= 205);
  });

  // ---------- P1: Mixed-feeding & no breastfeeding volume estimation ----------
  await test('Mixed-feeding scenario: never estimates breastfeeding ml, tracks minutes & unmeasured count separately', async () => {
    const now = '2026-12-10T18:00:00Z';
    const baby = { id: 'b-mix', name: 'Mixed Synth', birth: '2026-10-20T08:00:00Z', sex: 'M', gestation: '40', feeding: 'mixed' };
    const records = [
      { id: 'm1', babyId: 'b-mix', type: 'feed', at: '2026-12-10T02:00:00Z', method: 'breast', ml: null, minutes: 18 },
      { id: 'm2', babyId: 'b-mix', type: 'feed', at: '2026-12-10T06:00:00Z', method: 'expressed', ml: 100 },
      { id: 'm3', babyId: 'b-mix', type: 'feed', at: '2026-12-10T10:00:00Z', method: 'breast', minutes: 15 },
      { id: 'm4', babyId: 'b-mix', type: 'feed', at: '2026-12-10T14:00:00Z', method: 'formula', ml: 120 },
      { id: 'm5', babyId: 'b-mix', type: 'feed', at: '2026-12-10T17:30:00Z', method: 'mixed', ml: null, minutes: 12 },
      { id: 'w1', babyId: 'b-mix', type: 'growth', at: '2026-12-08T09:00:00Z', weight_g: 4400 },
    ];
    const report = NutritionEngine.analyzeNutrition({ baby, records, now, timezone: 'UTC' });
    assert.equal(report.rolling24h.feedCount, 5);
    assert.equal(report.rolling24h.measuredFeedCount, 2);
    assert.equal(report.rolling24h.unmeasuredFeedCount, 3);
    assert.equal(report.rolling24h.totalMl, 220, 'must sum ONLY explicitly measured ml (100 + 120)');
    assert.equal(report.rolling24h.avgVolumeMl, 110, 'avg volume divides by measuredFeedCount (2), not total feeds');
    assert.equal(report.rolling24h.breastfeedCount, 2);
    assert.equal(report.rolling24h.breastfeedMinutes, 45);
    assert.equal(report.rolling24h.mlPerKg, 50); // 220 / 4.4
    assert.equal(report.rolling24h.hasUnmeasuredFeeds, true);

    const { insights, suppressed } = NutritionInsights.generateNutritionInsights(report, { locale: 'en', selectedDays: 7 });
    assert.equal(suppressed.length, 0);
    assert.ok(insights.some((i) => i.id.startsWith('nutrition_unmeasured_feeds')));
  });

  // ---------- P1: Insufficient data & missing/stale weight ----------
  await test('Insufficient-data and missing-weight scenarios return honest uncertainty without fabricated metrics', async () => {
    const now = '2026-12-10T12:00:00Z';
    const baby = { id: 'b-empty', name: 'Sparse Synth', birth: '2026-11-01T08:00:00Z', sex: 'X', feeding: 'formula' };
    const records = [
      { id: 's1', babyId: 'b-empty', type: 'feed', at: '2026-12-10T08:00:00Z', method: 'formula', ml: 90 },
    ];
    const report = NutritionEngine.analyzeNutrition({ baby, records, now, timezone: 'UTC' });
    assert.equal(report.latestWeight, null);
    assert.equal(report.rolling24h.mlPerKg, null);
    assert.equal(report.dataQuality.missingWeight, true);
    assert.equal(report.trends['7d'].insufficientData, true);
    assert.equal(report.trends['7d'].missingDaysCount, 6);

    for (const locale of ['pt-PT', 'en', 'es-ES']) {
      const { insights, suppressed } = NutritionInsights.generateNutritionInsights(report, { locale, selectedDays: 7 });
      assert.equal(suppressed.length, 0, `${locale}: zero suppressed insights`);
      assert.ok(insights.some((i) => i.id === 'nutrition_missing_weight'));
      assert.ok(insights.some((i) => i.id.startsWith('nutrition_insufficient_data')));
    }

    // Stale weight (> 30 days)
    const staleReport = NutritionEngine.analyzeNutrition({
      baby,
      records: [...records, { id: 'w-old', babyId: 'b-empty', type: 'growth', at: '2026-10-25T10:00:00Z', weight_g: 3800 }],
      now,
      timezone: 'UTC',
    });
    assert.equal(staleReport.latestWeight.isStale, true);
    assert.equal(staleReport.dataQuality.staleWeight, true);
  });

  // ---------- P1: Preterm corrected age & ESPGHAN reference gating ----------
  await test('Preterm corrected age calculation and ESPGHAN preterm reference applicability', async () => {
    const now = '2026-12-10T12:00:00Z';
    // Born 70 days ago at 34+2 weeks -> 40w - 34w2d = 5w5d = 40 days offset -> corrected age = 30 days
    const pretermBaby = { id: 'b-pre', name: 'Preterm Synth', birth: '2026-10-01T12:00:00Z', sex: 'M', gestation: '34+2', feeding: 'formula' };
    const report = NutritionEngine.analyzeNutrition({ baby: pretermBaby, records: [], now, timezone: 'UTC' });
    assert.equal(report.age.chronologicalAgeDays, 70);
    assert.equal(report.age.isPreterm, true);
    assert.equal(report.age.correctedAgeApplicable, true);
    assert.equal(report.age.gestationWeeks, 34);
    assert.equal(report.age.gestationDaysRemainder, 2);
    assert.equal(report.age.correctedAgeDays, 30);

    const pretermRefs = NutritionKnowledge.getApplicableReferences({
      chronologicalAgeDays: report.age.chronologicalAgeDays,
      correctedAgeDays: report.age.correctedAgeDays,
      feedingModes: ['formula'],
      isPreterm: true,
      locale: 'en',
    });
    assert.ok(pretermRefs.some((r) => r.id === 'espghan-preterm-2022'), 'ESPGHAN preterm ref shown for preterm');

    const termRefs = NutritionKnowledge.getApplicableReferences({
      chronologicalAgeDays: 70,
      correctedAgeDays: null,
      feedingModes: ['formula'],
      isPreterm: false,
      locale: 'en',
    });
    assert.ok(!termRefs.some((r) => r.id === 'espghan-preterm-2022'), 'ESPGHAN preterm ref hidden for term');
  });

  // ---------- P1: Timezone & DST accuracy ----------
  await test('Timezone & DST accuracy: spring-forward 23h day and fall-back 25h day in Europe/Lisbon', async () => {
    // Europe/Lisbon spring forward: 2026-03-29 (23h day)
    const springReport = NutritionEngine.analyzeNutrition({
      baby: { id: 'b-dst', name: 'DST', birth: '2026-01-01T00:00:00Z', feeding: 'formula' },
      records: [
        { id: 'd1', babyId: 'b-dst', type: 'feed', at: '2026-03-29T00:30:00Z', method: 'formula', ml: 100 },
        { id: 'd2', babyId: 'b-dst', type: 'feed', at: '2026-03-29T08:00:00Z', method: 'formula', ml: 110 },
      ],
      now: '2026-03-29T22:30:00Z', // 23:30 WEST
      timezone: 'Europe/Lisbon',
    });
    assert.equal(springReport.calendarToday.dayKey, '2026-03-29');
    assert.equal(springReport.calendarToday.dayDurationHours, 23);
    assert.ok(springReport.dataQuality.dstTransitionDays.some((d) => d.dayKey === '2026-03-29' && d.durationHours === 23));

    // Europe/Lisbon fall back: 2026-10-25 (25h day)
    const fallReport = NutritionEngine.analyzeNutrition({
      baby: { id: 'b-dst', name: 'DST', birth: '2026-01-01T00:00:00Z', feeding: 'formula' },
      records: [
        { id: 'd3', babyId: 'b-dst', type: 'feed', at: '2026-10-25T00:30:00Z', method: 'formula', ml: 120 },
      ],
      now: '2026-10-25T23:00:00Z', // 23:00 WET (24h elapsed of 25h day)
      timezone: 'Europe/Lisbon',
    });
    assert.equal(fallReport.calendarToday.dayKey, '2026-10-25');
    assert.equal(fallReport.calendarToday.dayDurationHours, 25);
    assert.equal(fallReport.calendarToday.elapsedHours, 24);
  });

  // ---------- P1 & P3: Multi-period trends (3d/7d/14d/30d), weight correlation & PT/EN/ES insights ----------
  await test('Multi-period trends (3d/7d/14d/30d), weight correlation & validated PT/EN/ES insights', async () => {
    const nowMs = Date.parse('2026-12-10T18:00:00Z');
    const D = 86400000;
    const baby = { id: 'b-trend', name: 'Trend Synth', birth: '2026-09-15T08:00:00Z', sex: 'F', gestation: '39', feeding: 'formula' };
    const records = [];
    // 14 days of feeds where recent 6 days have higher per-feed volume (+25%)
    for (let d = 13; d >= 0; d--) {
      if (d === 9) continue; // deliberate 1 missing day to test missing-day detection
      const ml = d < 6 ? 125 : 100;
      for (const hr of [2, 7, 11, 15, 19, 22]) {
        const ts = nowMs - d * D;
        const dt = new Date(ts);
        dt.setUTCHours(hr, 0, 0, 0);
        if (dt.getTime() > nowMs) continue;
        records.push({ id: `tf-${d}-${hr}`, babyId: 'b-trend', type: 'feed', at: dt.toISOString(), method: 'formula', ml });
      }
    }
    records.push({ id: 'tw-1', babyId: 'b-trend', type: 'growth', at: new Date(nowMs - 14 * D).toISOString(), weight_g: 4600 });
    records.push({ id: 'tw-2', babyId: 'b-trend', type: 'growth', at: new Date(nowMs - 2 * D).toISOString(), weight_g: 4960 });

    const report = NutritionEngine.analyzeNutrition({ baby, records, now: nowMs, timezone: 'UTC' });
    assert.ok(report.trends['3d'] && report.trends['7d'] && report.trends['14d'] && report.trends['30d']);
    assert.equal(report.trends['14d'].missingDaysCount, 1);
    assert.ok(report.trends['14d'].deltaVolumePct > 15, 'detects positive volume shift');
    assert.equal(report.weightCorrelation.hasEnoughWeightPoints, true);
    assert.equal(report.weightCorrelation.overallWeightGainGPerDay, 30); // 360g / 12d = 30 g/d
    assert.equal(report.weightCorrelation.pairs.length, 2);

    for (const locale of ['pt-PT', 'en', 'es-ES']) {
      const { insights, suppressed } = NutritionInsights.generateNutritionInsights(report, { locale, selectedDays: 14 });
      assert.equal(suppressed.length, 0, `${locale}: no insight suppressed by safety contracts`);
      assert.ok(insights.length >= 3, `${locale}: generated multiple explainable insights`);
      for (const ins of insights) {
        assert.equal(ins.requiresExternalAI, false);
        assert.equal(Contracts.findForbiddenLanguage(`${ins.title} ${ins.explanation}`).length, 0);
      }
    }
  });

  // ---------- P2: Knowledge registry traceability & safety ----------
  await test('Knowledge registry enforces metadata completeness and zero prescriptive/diagnostic language', async () => {
    assert.ok(NutritionKnowledge.KNOWLEDGE_VERSION);
    assert.ok(NutritionKnowledge.REFERENCES.length >= 5);
    const orgs = NutritionKnowledge.REFERENCES.map((r) => r.organization).join(' ');
    for (const expected of ['WHO', 'NHS', 'AAP', 'ESPGHAN', 'DGS']) {
      assert.ok(orgs.includes(expected), `Registry must include ${expected}`);
    }
    for (const locale of ['pt-PT', 'en', 'es-ES']) {
      const refs = NutritionKnowledge.getApplicableReferences({ isPreterm: true, locale });
      for (const ref of refs) {
        assert.equal(ref.category, 'clinical_reference');
        assert.ok(Contracts.SOURCES[ref.sourceKey], `sourceKey ${ref.sourceKey} must exist in Contracts.SOURCES`);
        assert.ok(ref.publicationDate && ref.population && ref.limitations && ref.url);
        const allText = `${ref.summary} ${(ref.educationalPoints || []).join(' ')}`;
        assert.equal(Contracts.findForbiddenLanguage(allText).length, 0, `Forbidden clinical language in ${ref.id} (${locale})`);
      }
    }
  });

  // ---------- P4: i18n parity check for all ni_* keys ----------
  await test('All V5.1 Nutrition Intelligence UI keys exist in pt-PT, en, and es-ES', async () => {
    const i18nSrc = fs.readFileSync(path.join(__dirname, 'app-v45/src/lib/i18n.ts'), 'utf8');
    const ptBlock = i18nSrc.slice(i18nSrc.indexOf("'pt-PT':"), i18nSrc.indexOf('\n  en:'));
    const enBlock = i18nSrc.slice(i18nSrc.indexOf('\n  en:'), i18nSrc.indexOf("'es-ES':"));
    const esBlock = i18nSrc.slice(i18nSrc.indexOf("'es-ES':"));
    const ptKeys = [...ptBlock.matchAll(/\b(ni_[a-z0-9_]+):/g)].map((m) => m[1]);
    assert.ok(ptKeys.length >= 50, 'Expected at least 50 ni_* keys');
    for (const k of ptKeys) {
      assert.ok(enBlock.includes(`${k}:`), `Missing EN key: ${k}`);
      assert.ok(esBlock.includes(`${k}:`), `Missing ES key: ${k}`);
    }
  });

  console.log(`\nV5.1 Nutrition Intelligence tests: ${passed} passed`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
