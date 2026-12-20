'use strict';
// Nurture V5.2 — Growth, Sleep, Diaper, Milestones, Integrated Intelligence & P0 Nutrition Accuracy tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const Version = require('./src/v44/version.js');
const Contracts = require('./src/v44/intelligence/contracts.js');
const NutritionEngine = require('./src/v44/intelligence/nutritionEngine.js');
const GrowthEngine = require('./src/v44/intelligence/growthEngine.js');
const SleepEngine = require('./src/v44/intelligence/sleepEngine.js');
const DiaperEngine = require('./src/v44/intelligence/diaperEngine.js');
const MilestonesRegistry = require('./src/v44/intelligence/milestonesRegistry.js');
const IntegratedIntelligence = require('./src/v44/intelligence/integratedIntelligence.js');

async function run() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS:', name);
  }

  // ---------- Version ----------
  await test('Version metadata (current release candidate)', async () => {
    assert.equal(Version.APP_VERSION, require('./src/v44/version.js').APP_VERSION);
    assert.ok(Array.isArray(Version.WHATS_NEW) && Version.WHATS_NEW.length >= 4);
  });

  // ---------- P0: V5.1 Nutrition Accuracy Gate ----------
  await test('P0: Historical ml/kg NEVER uses future weight; pre-birth days excluded; strict baby isolation', async () => {
    const now = '2026-12-10T18:00:00Z';
    const baby = { id: 'b1', name: 'Newborn A', birth: '2026-12-07T08:00:00Z', sex: 'F', gestation: '39', feeding: 'mixed' };
    const records = [
      // Day 2026-12-07 (BEFORE first weight on 2026-12-09) -> ml/kg MUST be null!
      { id: 'f1', babyId: 'b1', type: 'feed', at: '2026-12-07T10:00:00Z', method: 'formula', ml: 50 },
      { id: 'f2', babyId: 'b1', type: 'feed', at: '2026-12-07T11:00:00Z', method: 'formula', ml: 50 },
      { id: 'f3', babyId: 'b1', type: 'feed', at: '2026-12-07T11:30:00Z', method: 'formula', ml: 50 }, // 3 feeds in 1.5h -> limited, NOT observed/complete!
      // Day 2026-12-08: breast-only unmeasured day -> intakeState === 'unmeasured_only', totalMl === null
      { id: 'f4', babyId: 'b1', type: 'feed', at: '2026-12-08T08:00:00Z', method: 'breast', ml: null, minutes: 15 },
      // Day 2026-12-09: explicit observed zero ml
      { id: 'f5', babyId: 'b1', type: 'feed', at: '2026-12-09T09:00:00Z', method: 'formula', ml: 0 },
      // Weight recorded on 2026-12-09 -> only applies from 2026-12-09 onward!
      { id: 'w1', babyId: 'b1', type: 'growth', at: '2026-12-09T12:00:00Z', weight_g: 3300 },
      // Day 2026-12-10: measured feed after weight
      { id: 'f6', babyId: 'b1', type: 'feed', at: '2026-12-10T09:00:00Z', method: 'formula', ml: 99 },
      // Intruder records: another baby + missing babyId -> MUST be excluded!
      { id: 'other1', babyId: 'b2', type: 'feed', at: '2026-12-10T10:00:00Z', method: 'formula', ml: 500 },
      { id: 'orphan1', type: 'feed', at: '2026-12-10T11:00:00Z', method: 'formula', ml: 500 },
    ];

    const rep = NutritionEngine.analyzeNutrition({ baby, records, now, timezone: 'UTC' });
    const d07 = rep.trends['7d'].dailySeries.find((d) => d.dayKey === '2026-12-07');
    const d08 = rep.trends['7d'].dailySeries.find((d) => d.dayKey === '2026-12-08');
    const d09 = rep.trends['7d'].dailySeries.find((d) => d.dayKey === '2026-12-09');
    const d10 = rep.trends['7d'].dailySeries.find((d) => d.dayKey === '2026-12-10');
    const d05 = rep.trends['7d'].dailySeries.find((d) => d.dayKey === '2026-12-05');

    assert.equal(d07.weightKgUsed, null, 'must never use future weight for historical day');
    assert.equal(d07.mlPerKg, null, 'historical ml/kg must be null before first weight');
    assert.equal(d07.status, 'limited', '3 feeds within 1.5h must not be marked complete/observed');
    assert.equal(d08.intakeState, 'unmeasured_only');
    assert.equal(d08.totalMl, null, 'unmeasured-only day must not report 0 ml');
    assert.equal(d09.intakeState, 'observed_zero');
    assert.equal(d09.totalMl, 0, 'explicitly observed 0 ml is preserved as 0');
    assert.equal(d10.totalMl, 99, 'strict baby isolation excludes b2 and orphan records');
    assert.equal(d10.mlPerKg, 30); // 99 / 3.3
    assert.equal(d05.status, 'pre_birth');
    assert.equal(rep.trends['7d'].preBirthDaysCount, 3); // Dec 4, 5, 6
    assert.equal(rep.trends['7d'].missingDaysCount, 0, 'pre-birth days excluded from missing count');
  });

  // ---------- P1: WHO 2006 independent test vectors & Growth Intelligence ----------
  await test('P1: WHO 2006 z-scores and percentiles match official WHO LMS test vectors without extrapolation', async () => {
    // Independent WHO 2006 Child Growth Standards medians (P50 -> z=0.00, p=50.0):
    const boyBirthW = GrowthEngine.evaluateWhoPoint('M', 'weight', 0, 3346.4);
    assert.equal(boyBirthW.eligible, true);
    assert.ok(Math.abs(boyBirthW.z) < 0.02, `expected z~0, got ${boyBirthW.z}`);
    assert.ok(Math.abs(boyBirthW.percentile - 50) < 0.6);

    const girlBirthW = GrowthEngine.evaluateWhoPoint('F', 'weight', 0, 3232.2);
    assert.equal(girlBirthW.eligible, true);
    assert.ok(Math.abs(girlBirthW.z) < 0.02);

    const boy12mW = GrowthEngine.evaluateWhoPoint('M', 'weight', 12 * (365.25 / 12), 9647.9);
    assert.equal(boy12mW.eligible, true);
    assert.ok(Math.abs(boy12mW.z) < 0.02);

    const girl24mStand = GrowthEngine.evaluateWhoPoint('F', 'length', 24 * (365.25 / 12), 85.7153);
    assert.equal(girl24mStand.eligible, true);
    assert.equal(girl24mStand.statureMode, 'standing_height');
    assert.ok(Math.abs(girl24mStand.z) < 0.02);

    // Boundaries: no extrapolation beyond 60m, no WHO when sex unspecified or negative preterm corrected age
    assert.equal(GrowthEngine.evaluateWhoPoint('M', 'weight', 1900, 19000).reason, 'beyond_who_60m');
    assert.equal(GrowthEngine.evaluateWhoPoint('X', 'weight', 30, 4200).reason, 'sex_unspecified');
    assert.equal(GrowthEngine.evaluateWhoPoint('M', 'weight', -10, 2100).reason, 'age_negative_preterm');
  });

  await test('P1: Growth velocity, change since birth, preterm corrected age, invalid/duplicate/inconsistent handling', async () => {
    const now = '2026-12-10T12:00:00Z';
    const preterm = { id: 'b-pre', name: 'Pre', birth: '2026-10-01T12:00:00Z', sex: 'M', gestation: '34+0' };
    const records = [
      { id: 'g0', babyId: 'b-pre', type: 'growth', at: '2026-10-02T12:00:00Z', weight_g: 2200, length_cm: 45.0, head_cm: 31.5 },
      { id: 'g1', babyId: 'b-pre', type: 'growth', at: '2026-11-15T12:00:00Z', weight_g: 3200, length_cm: 50.0, head_cm: 34.5 },
      // Duplicate within 5 min
      { id: 'g1-dup', babyId: 'b-pre', type: 'growth', at: '2026-11-15T12:02:00Z', weight_g: 3200 },
      // Valid latest measurement (25 days later, +750g -> 30 g/d, 210 g/wk)
      { id: 'g2', babyId: 'b-pre', type: 'growth', at: '2026-12-10T12:00:00Z', weight_g: 3950, length_cm: 53.0, head_cm: 36.2 },
      // Invalid out-of-bounds measurement
      { id: 'g-bad', babyId: 'b-pre', type: 'growth', at: '2026-12-09T12:00:00Z', weight_g: 99999 },
    ];
    const g = GrowthEngine.analyzeGrowth({ baby: preterm, records, now });
    assert.equal(g.series.weight.length, 3);
    assert.equal(g.dataQuality.duplicateCount, 1);
    assert.equal(g.dataQuality.invalidCount, 1);
    assert.equal(g.velocities.weight.latestRate, 30);
    assert.equal(g.velocities.weight.latestWeekly, 210);
    assert.equal(g.weightChangeSinceBirth.deltaG, 1750);
    // Chronological 70d at 34+0 -> corrected age = 28d -> WHO eligible on corrected age!
    assert.equal(g.latest.weight.ageBasis, 'corrected');
    assert.equal(g.latest.weight.correctedAgeDays, 28);
    assert.equal(g.latest.weight.who.eligible, true);
    // Day 1 measurement had corrected age -41d -> WHO NOT extrapolated
    assert.equal(g.series.weight[0].who.eligible, false);
    assert.ok(g.referenceCurves.weight && g.referenceCurves.weight.points.length >= 10);
  });

  // ---------- P2: Sleep Intelligence ----------
  await test('P2: Sleep analytics merges overlapping sessions, handles ongoing timer & splits day/night accurately', async () => {
    const now = '2026-12-10T12:00:00Z';
    const baby = { id: 'b-sl', name: 'Sleeper', birth: '2026-10-01T00:00:00Z' };
    const records = [
      // Overnight 22:00 -> 04:00 (360 min night)
      { id: 's1', babyId: 'b-sl', type: 'sleep', at: '2026-12-09T22:00:00Z', minutes: 360 },
      // Overlapping duplicate 01:00 -> 03:00 (must NOT add 120 extra min!)
      { id: 's2', babyId: 'b-sl', type: 'sleep', at: '2026-12-10T01:00:00Z', minutes: 120 },
      // Morning nap 08:00 -> 09:30 (90 min day; wake window after 04:00 = 240 min)
      { id: 's3', babyId: 'b-sl', type: 'sleep', at: '2026-12-10T08:00:00Z', minutes: 90 },
    ];
    // Ongoing session started at 11:00 -> 60 min day
    const sl = SleepEngine.analyzeSleep({
      baby,
      records,
      now,
      timezone: 'UTC',
      activeSleepStartIso: '2026-12-10T11:00:00Z',
    });
    assert.equal(sl.dataQuality.overlapCount, 1);
    assert.equal(sl.dataQuality.hasOngoing, true);
    // Total non-overlapping in 24h = 360 (night) + 90 (day) + 60 (ongoing day) = 510 min
    assert.equal(sl.rolling24h.totalMin, 510);
    assert.equal(sl.rolling24h.nightMin, 360);
    assert.equal(sl.rolling24h.dayMin, 150);
    assert.equal(sl.rolling24h.longestEpisodeMin, 360);
    assert.equal(sl.rolling24h.wakeWindows.count, 2); // 04:00->08:00 (240m) and 09:30->11:00 (90m)
  });

  // ---------- P3: Diaper & Care Intelligence ----------
  await test('P3: Diaper analytics counts standalone and feed-attached diapers with rolling 24h & calendar summaries', async () => {
    const now = '2026-12-10T15:00:00Z';
    const baby = { id: 'b-dp', name: 'Diaper', birth: '2026-11-01T00:00:00Z' };
    const records = [
      { id: 'd1', babyId: 'b-dp', type: 'diaper', at: '2026-12-09T20:00:00Z', diaper: 'wet' },
      { id: 'd2', babyId: 'b-dp', type: 'feed', at: '2026-12-10T06:00:00Z', ml: 100, diaper: 'both' },
      { id: 'd3', babyId: 'b-dp', type: 'diaper', at: '2026-12-10T11:00:00Z', diaper: 'dirty' },
      { id: 'd4', babyId: 'b-dp', type: 'diaper', at: '2026-12-10T13:00:00Z', diaper: 'unknown' },
    ];
    const dp = DiaperEngine.analyzeDiapers({ baby, records, now, timezone: 'UTC' });
    assert.equal(dp.rolling24h.totalChanges, 4);
    assert.equal(dp.rolling24h.totalWet, 2); // d1 + d2(both)
    assert.equal(dp.rolling24h.totalDirty, 2); // d2(both) + d3
    assert.equal(dp.rolling24h.unknownCount, 1);
    assert.equal(dp.rolling24h.feedsInWindow, 1);
    assert.equal(dp.calendarToday.totalChanges, 3);
  });

  // ---------- P4: Development Milestones ----------
  await test('P4: Milestones registry cites CDC/WHO, uses corrected age, and reads existing observations without migration', async () => {
    const baby = { id: 'b-ms', name: 'MS', birth: '2026-08-01T00:00:00Z' };
    const payload = MilestonesRegistry.formatObservationPayload('cdc-4m-mot-1', 'Cabeça firme ao colo');
    const records = [
      { id: 'obs-1', babyId: 'b-ms', type: 'observation', at: '2026-12-09T10:00:00Z', ...payload },
    ];
    const view = MilestonesRegistry.buildMilestoneView({
      baby,
      records,
      chronologicalAgeDays: 130,
      correctedAgeDays: 115,
      locale: 'pt-PT',
    });
    assert.equal(view.usesCorrectedAge, true);
    assert.equal(view.recommendedStageMonths, 4);
    assert.equal(view.observedCount, 1);
    const matched = view.items.find((i) => i.id === 'cdc-4m-mot-1');
    assert.equal(matched.observed, true);
    assert.equal(matched.observationNote, 'Cabeça firme ao colo');
    assert.equal(Contracts.findForbiddenLanguage(view.safetyNotice).length, 0);
  });

  // ---------- P5: Integrated Baby Intelligence & Multi-baby Isolation ----------
  await test('P5: Integrated intelligence strictly isolates babies and validates all insights across PT/EN/ES', async () => {
    const now = '2026-12-10T18:00:00Z';
    const babyA = { id: 'baby-A', name: 'A', birth: '2026-10-01T08:00:00Z', sex: 'F', gestation: '39', feeding: 'formula' };
    const babyB = { id: 'baby-B', name: 'B', birth: '2026-09-01T08:00:00Z', sex: 'M', gestation: '40', feeding: 'formula' };
    const mixedRecords = [
      { id: 'a-f1', babyId: 'baby-A', type: 'feed', at: '2026-12-08T08:00:00Z', method: 'formula', ml: 100, diaper: 'wet' },
      { id: 'a-f2', babyId: 'baby-A', type: 'feed', at: '2026-12-09T08:00:00Z', method: 'formula', ml: 110, diaper: 'both' },
      { id: 'a-f3', babyId: 'baby-A', type: 'feed', at: '2026-12-10T08:00:00Z', method: 'formula', ml: 120, diaper: 'wet' },
      { id: 'a-s1', babyId: 'baby-A', type: 'sleep', at: '2026-12-08T21:00:00Z', minutes: 300 },
      { id: 'a-s2', babyId: 'baby-A', type: 'sleep', at: '2026-12-09T21:00:00Z', minutes: 320 },
      { id: 'a-w1', babyId: 'baby-A', type: 'growth', at: '2026-11-10T10:00:00Z', weight_g: 4100 },
      { id: 'a-w2', babyId: 'baby-A', type: 'growth', at: '2026-12-09T10:00:00Z', weight_g: 4970 },
      // Baby B records that MUST NEVER appear in Baby A output
      { id: 'b-f1', babyId: 'baby-B', type: 'feed', at: '2026-12-10T09:00:00Z', method: 'formula', ml: 999 },
      { id: 'b-w1', babyId: 'baby-B', type: 'growth', at: '2026-12-10T09:00:00Z', weight_g: 8500 },
    ];

    for (const locale of ['pt-PT', 'en', 'es-ES']) {
      const outA = IntegratedIntelligence.analyzeBaby({ baby: babyA, records: mixedRecords, now, timezone: 'UTC', locale });
      assert.equal(outA.babyId, 'baby-A');
      assert.equal(outA.growth.latest.weight.value, 4970, 'must not leak Baby B weight');
      assert.equal(outA.nutrition.calendarToday.totalMl, 120, 'must not leak Baby B feed');
      assert.equal(outA.suppressedInsights.length, 0, `${locale}: zero suppressed insights`);
      assert.ok(outA.insights.length >= 3, `${locale}: generated multi-domain insights`);
      for (const ins of outA.insights) {
        assert.equal(ins.requiresExternalAI, false);
        assert.equal(Contracts.findForbiddenLanguage(`${ins.title} ${ins.explanation}`).length, 0);
      }
    }
  });

  // ---------- P6: Full PT-PT / EN / ES-ES i18n parity for V5.2 keys ----------
  await test('P6: All V5.2 gd_* and P0 ni_* UI keys exist in pt-PT, en, and es-ES', async () => {
    const i18nSrc = fs.readFileSync(path.join(__dirname, 'app-v45/src/lib/i18n.ts'), 'utf8');
    const ptBlock = i18nSrc.slice(i18nSrc.indexOf("'pt-PT':"), i18nSrc.indexOf('\n  en:'));
    const enBlock = i18nSrc.slice(i18nSrc.indexOf('\n  en:'), i18nSrc.indexOf("'es-ES':"));
    const esBlock = i18nSrc.slice(i18nSrc.indexOf("'es-ES':"));
    const keys = [...ptBlock.matchAll(/\b((?:gd|ni)_[a-z0-9_]+):/g)].map((m) => m[1]);
    assert.ok(keys.length >= 90, `Expected >= 90 ni_/gd_ keys, got ${keys.length}`);
    for (const k of keys) {
      assert.ok(enBlock.includes(`${k}:`), `Missing EN key: ${k}`);
      assert.ok(esBlock.includes(`${k}:`), `Missing ES key: ${k}`);
    }
  });

  console.log(`\nV5.2 Growth & Development Intelligence tests: ${passed} passed`);
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
