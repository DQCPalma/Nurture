/* Nurture V5.2 — Deterministic Local-First Growth Intelligence Engine
 *
 * Reuses verified official WHO 2006 LMS datasets from `www/intelligence.js` (BCI, 0–13 weeks)
 * and `www/extended.js` (BCI31, 3–60 months, recumbent/standing transition at 24 months).
 * - Zero duplicate WHO tables; zero extrapolation beyond validated 0–60 month bounds.
 * - Supports weight (g/kg), length/height (cm), and head circumference (cm).
 * - Sex-specific percentiles and z-scores, chronological & preterm corrected age.
 * - Growth velocity (g/day, g/week, cm/week, cm/month) and weight change since birth.
 * - Detects invalid, duplicated, and inconsistent measurements without silent data loss.
 * - APPROXIMATE: LMS rows are weekly (0–13 w) / monthly (3–60 m) and linearly interpolated; see WHO_APPROXIMATION.
 * - WHO length (<24 m, recumbent) vs height (≥24 m, standing) differ by 0.7 cm; posture is handled explicitly.
 * - Strictly distinguishes recorded measurements from WHO reference distributions.
 */
(function (root) {
  'use strict';

  const BCI =
    (typeof require === 'function' ? require('../../../www/intelligence.js') : null) ||
    root.BCI;
  const BCI31 =
    (typeof require === 'function' ? require('../../../www/extended.js') : null) ||
    root.BCI31;
  const NutritionEngine =
    (typeof require === 'function' ? require('./nutritionEngine.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.NutritionEngine);

  const ENGINE_VERSION = '5.2.0';
  const WHO_MAX_DAYS = 60 * (365.25 / 12); // 1826.25 days (60 months)
  const PERCENTILE_Z = {
    p3: -1.8807936,
    p15: -1.0364334,
    p50: 0,
    p85: 1.0364334,
    p97: 1.8807936,
  };

  const BOUNDS = {
    weight_g: { min: 300, max: 40000 },
    length_cm: { min: 25, max: 130 },
    head_cm: { min: 20, max: 65 },
  };

  const STANDING_FROM_DAYS = 24 * (365.25 / 12);
  const POSTURE_OFFSET_CM = 0.7; // WHO 2006: recumbent length − standing height

  // Largest |z| difference from WHO's official daily tables at −3..+3 SD, measured 2026-12-11 over days 0–1826,
  // both sexes, then rounded up. Enforced by test_v53_family.cjs against tests/fixtures/who2006_daily_vectors.json.
  const WHO_APPROXIMATION = {
    method: 'linear_interpolation_of_sampled_lms',
    official: false,
    maxAbsZError: { weightFirst2Weeks: 0.15, otherwise: 0.04 },
  };

  function approximationFor(metric, ageDays) {
    const e = WHO_APPROXIMATION.maxAbsZError;
    return { approximate: true, maxAbsZError: metric === 'weight' && ageDays < 14 ? e.weightFirst2Weeks : e.otherwise };
  }

  function normPosture(p) {
    return p === 'recumbent' || p === 'standing' ? p : null;
  }

  function round1(n) {
    return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
  }
  function round2(n) {
    return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }

  /**
   * Computes WHO 2006 z-score and percentile for a single measurement using reused BCI/BCI31 LMS tables.
   * Never extrapolates outside [0, 60 months] or when sex is unspecified.
   */
  function evaluateWhoPoint(sex, metric, ageDays, value, posture) {
    if (!BCI || !BCI31) return { eligible: false, reason: 'who_tables_unavailable', z: null, percentile: null };
    if (sex !== 'M' && sex !== 'F') return { eligible: false, reason: 'sex_unspecified', z: null, percentile: null };
    if (!Number.isFinite(value) || value <= 0) return { eligible: false, reason: 'invalid_value', z: null, percentile: null };
    if (!Number.isFinite(ageDays)) return { eligible: false, reason: 'invalid_age', z: null, percentile: null };
    if (ageDays < 0) return { eligible: false, reason: 'age_negative_preterm', z: null, percentile: null };
    if (ageDays > WHO_MAX_DAYS) return { eligible: false, reason: 'beyond_who_60m', z: null, percentile: null };

    const lmsRow = BCI31.lms(sex, metric, ageDays);
    if (!lmsRow) return { eligible: false, reason: 'out_of_range', z: null, percentile: null };
    const [l, m, s] = lmsRow;
    // Convert a stature measured in the other posture to the one WHO uses at this age (recorded value is untouched).
    const whoPosture = metric === 'length' ? (ageDays >= STANDING_FROM_DAYS ? 'standing' : 'recumbent') : null;
    const recordedPosture = metric === 'length' ? normPosture(posture) : null;
    const postureAdjustmentCm =
      recordedPosture && recordedPosture !== whoPosture
        ? whoPosture === 'standing' ? -POSTURE_OFFSET_CM : POSTURE_OFFSET_CM
        : 0;
    const x = metric === 'weight' ? value / 1000 : value + postureAdjustmentCm;
    const z = Math.abs(l) < 1e-8 ? Math.log(x / m) / s : (Math.pow(x / m, l) - 1) / (l * s);
    if (!Number.isFinite(z)) return { eligible: false, reason: 'z_non_finite', z: null, percentile: null };

    const outOfTail = Math.abs(z) > 3;
    const percentile = outOfTail ? null : round1(BCI.cdf(z));
    return {
      eligible: true,
      reason: outOfTail ? 'extreme_z_beyond_3sd' : null,
      z: round2(z),
      percentile,
      medianReference: metric === 'weight' ? Math.round(m * 1000) : round2(m),
      statureMode: metric === 'length' ? (whoPosture === 'standing' ? 'standing_height' : 'recumbent_length') : null,
      recordedPosture,
      postureAssumed: metric === 'length' && recordedPosture === null,
      postureAdjustmentCm,
      approximation: approximationFor(metric, ageDays),
    };
  }

  /**
   * Builds WHO 2006 reference percentile curves (P3, P15, P50, P85, P97) for charting.
   * Strictly bounded to [0, 60 months] with zero extrapolation.
   */
  function buildWhoReferenceCurves(sex, metric, minAgeDays, maxAgeDays, steps) {
    if (!BCI || !BCI31 || (sex !== 'M' && sex !== 'F')) return null;
    const lo = Math.max(0, Number.isFinite(minAgeDays) ? minAgeDays : 0);
    const hi = Math.min(WHO_MAX_DAYS, Math.max(lo + 14, Number.isFinite(maxAgeDays) ? maxAgeDays : 180));
    if (lo > WHO_MAX_DAYS) return null;

    const count = Math.max(8, Math.min(40, steps || 20));
    const points = [];
    for (let i = 0; i <= count; i++) {
      const d = lo + ((hi - lo) * i) / count;
      const lmsRow = BCI31.lms(sex, metric, d);
      if (!lmsRow) continue;
      const toUnit = (q) => (metric === 'weight' ? Math.round(q * 1000) : round2(q));
      points.push({
        ageDays: round1(d),
        p3: toUnit(BCI.quantile(lmsRow, PERCENTILE_Z.p3)),
        p15: toUnit(BCI.quantile(lmsRow, PERCENTILE_Z.p15)),
        p50: toUnit(BCI.quantile(lmsRow, PERCENTILE_Z.p50)),
        p85: toUnit(BCI.quantile(lmsRow, PERCENTILE_Z.p85)),
        p97: toUnit(BCI.quantile(lmsRow, PERCENTILE_Z.p97)),
      });
    }

    return {
      category: 'who_reference_distribution',
      source: 'WHO Child Growth Standards (2006)',
      sourceUrl: BCI.SOURCES?.[metric] || 'https://www.who.int/tools/child-growth-standards',
      approximation: WHO_APPROXIMATION,
      sex,
      metric,
      minAgeDays: round1(lo),
      maxAgeDays: round1(hi),
      points,
    };
  }

  function computeSeriesVelocity(points, unit) {
    if (!points || points.length < 2) {
      return { latestRate: null, overallRate: null, latestWeekly: null, latestMonthly: null, spanDays: null, hasEnoughPoints: false };
    }
    const last = points[points.length - 1];
    const prev = points[points.length - 2];
    const first = points[0];
    const minSpan = unit === 'g' ? 2 : 7;

    let latestRate = null;
    let latestWeekly = null;
    let latestMonthly = null;
    const recentSpan = (last.ms - prev.ms) / 86400000;
    // Length and height are different measurements: never derive a rate across a posture change.
    const posture = (p) => (p.who && p.who.statureMode ? p.posture || (p.who.statureMode === 'standing_height' ? 'standing' : 'recumbent') : p.posture || null);
    const recentPostureMixed = posture(last) !== posture(prev);
    const overallPostureMixed = posture(last) !== posture(first);
    if (recentSpan >= minSpan && !recentPostureMixed) {
      const perDay = (last.value - prev.value) / recentSpan;
      latestRate = unit === 'g' ? round1(perDay) : round2(perDay);
      latestWeekly = unit === 'g' ? round1(perDay * 7) : round2(perDay * 7);
      latestMonthly = unit === 'g' ? round1(perDay * 30.4375) : round2(perDay * 30.4375);
    }

    let overallRate = null;
    const totalSpan = (last.ms - first.ms) / 86400000;
    if (totalSpan >= minSpan && !overallPostureMixed) {
      const perDay = (last.value - first.value) / totalSpan;
      overallRate = unit === 'g' ? round1(perDay) : round2(perDay);
    }

    return {
      latestRate,
      overallRate,
      latestWeekly,
      latestMonthly,
      recentSpanDays: round1(recentSpan),
      totalSpanDays: round1(totalSpan),
      postureMixed: recentPostureMixed || overallPostureMixed,
      hasEnoughPoints: recentSpan >= minSpan || totalSpan >= minSpan,
    };
  }

  /**
   * Main entry point: analyzes growth history for one baby.
   */
  function analyzeGrowth(input) {
    const cfg = input || {};
    const baby = cfg.baby || null;
    const nowMs = cfg.now !== undefined && cfg.now !== null ? new Date(cfg.now).getTime() : Date.now();
    const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
    const allRecords = Array.isArray(cfg.records) ? cfg.records : [];

    // Strict baby isolation
    const babyRecords = baby && baby.id
      ? allRecords.filter((r) => (r.babyId ?? r.baby) === baby.id)
      : [];

    const birthMs = baby && baby.birth ? Date.parse(baby.birth) : NaN;
    const ageInfo = NutritionEngine
      ? NutritionEngine.computeBabyAgeInfo(baby, safeNowMs)
      : { chronologicalAgeDays: null, correctedAgeDays: null, isPreterm: false, correctedAgeApplicable: false, gestationWeeks: null };

    const gestTotalDays = NutritionEngine ? NutritionEngine.parseGestationDays(baby && baby.gestation) : null;
    const pretermOffsetDays =
      ageInfo.isPreterm && gestTotalDays !== null ? Math.max(0, 40 * 7 - gestTotalDays) : 0;

    const growthRaw = babyRecords
      .filter((r) => (r.type === 'growth' || r.collection === 'growth_measurements') && r.at)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));

    const invalidMeasurements = [];
    const inconsistentMeasurements = [];
    let duplicateCount = 0;

    const series = { weight: [], length: [], head: [] };
    const timeline = [];

    function pushMetric(metric, field, rawVal, rec, ms) {
      if (rawVal === undefined || rawVal === null || rawVal === '') return null;
      const val = Number(rawVal);
      const b = BOUNDS[field];
      if (!Number.isFinite(val) || val < b.min || val > b.max) {
        invalidMeasurements.push({ id: rec.id, at: rec.at, metric, value: rawVal, reason: 'out_of_plausible_bounds' });
        return null;
      }

      const list = series[metric];
      const prev = list.length ? list[list.length - 1] : null;
      // Deduplicate identical value logged within 5 minutes
      if (prev && Math.abs(ms - prev.ms) <= 5 * 60000 && prev.value === val) {
        duplicateCount += 1;
        return null;
      }

      // Flag physiologically suspicious inconsistencies without deleting the record
      let inconsistencyFlag = null;
      if (prev) {
        const dtDays = (ms - prev.ms) / 86400000;
        if ((metric === 'length' || metric === 'head') && val < prev.value - 1.5) {
          inconsistencyFlag = 'unexpected_decrease';
        } else if (metric === 'weight' && dtDays >= 1 && Math.abs(val - prev.value) / dtDays > 500) {
          inconsistencyFlag = 'extreme_daily_weight_shift';
        }
        if (inconsistencyFlag) {
          inconsistentMeasurements.push({ id: rec.id, at: rec.at, metric, value: val, previousValue: prev.value, reason: inconsistencyFlag });
        }
      }

      const chronAgeDays = Number.isFinite(birthMs) ? round2((ms - birthMs) / 86400000) : null;
      const useCorrected = Boolean(ageInfo.isPreterm && chronAgeDays !== null && chronAgeDays < 730);
      const evalAgeDays =
        chronAgeDays !== null
          ? useCorrected
            ? round2(chronAgeDays - pretermOffsetDays)
            : chronAgeDays
          : null;

      const recPosture = metric === 'length'
        ? normPosture(rec.length_posture ?? (rec.extraPayload && rec.extraPayload.length_posture))
        : null;
      const who = evaluateWhoPoint(baby && baby.sex, metric, evalAgeDays, val, recPosture);
      const point = {
        id: rec.id || `g-${metric}-${ms}`,
        at: new Date(ms).toISOString(),
        ms,
        value: metric === 'weight' ? Math.round(val) : round2(val),
        chronologicalAgeDays: chronAgeDays,
        correctedAgeDays: useCorrected ? evalAgeDays : null,
        ageBasis: useCorrected ? 'corrected' : 'chronological',
        who,
        posture: recPosture,
        inconsistencyFlag,
        note: rec.note || '',
      };
      list.push(point);
      return point;
    }

    for (const r of growthRaw) {
      const ms = Date.parse(r.at);
      if (!Number.isFinite(ms)) {
        invalidMeasurements.push({ id: r.id, at: r.at, reason: 'invalid_timestamp' });
        continue;
      }
      if (ms > safeNowMs) {
        invalidMeasurements.push({ id: r.id, at: r.at, reason: 'future_timestamp' });
        continue;
      }
      if (Number.isFinite(birthMs) && ms < birthMs - 86400000) {
        invalidMeasurements.push({ id: r.id, at: r.at, reason: 'before_birth' });
        continue;
      }

      const wPt = pushMetric('weight', 'weight_g', r.weight_g, r, ms);
      const lPt = pushMetric('length', 'length_cm', r.length_cm, r, ms);
      const hPt = pushMetric('head', 'head_cm', r.head_cm, r, ms);

      if (wPt || lPt || hPt) {
        timeline.push({
          id: r.id || `g-${ms}`,
          at: new Date(ms).toISOString(),
          ms,
          chronologicalAgeDays: (wPt || lPt || hPt).chronologicalAgeDays,
          correctedAgeDays: (wPt || lPt || hPt).correctedAgeDays,
          weight: wPt,
          length: lPt,
          head: hPt,
          note: r.note || '',
          caregiver: r.caregiver || '',
        });
      }
    }

    // Weight change since birth (if a measurement exists within 0..2 days of birth)
    let weightChangeSinceBirth = null;
    if (series.weight.length >= 2 && Number.isFinite(birthMs)) {
      const birthCandidates = series.weight.filter(
        (p) => p.chronologicalAgeDays !== null && p.chronologicalAgeDays >= -0.5 && p.chronologicalAgeDays <= 2.5
      );
      if (birthCandidates.length > 0) {
        const birthW = birthCandidates[0];
        const latestW = series.weight[series.weight.length - 1];
        if (latestW.id !== birthW.id) {
          const deltaG = latestW.value - birthW.value;
          weightChangeSinceBirth = {
            birthWeightG: birthW.value,
            birthWeightAt: birthW.at,
            latestWeightG: latestW.value,
            latestWeightAt: latestW.at,
            deltaG,
            deltaPct: round1((deltaG / birthW.value) * 100),
          };
        }
      }
    }

    const latestWeight = series.weight.length ? series.weight[series.weight.length - 1] : null;
    const latestLength = series.length.length ? series.length[series.length.length - 1] : null;
    const latestHead = series.head.length ? series.head[series.head.length - 1] : null;

    const velocities = {
      weight: computeSeriesVelocity(series.weight, 'g'),
      length: computeSeriesVelocity(series.length, 'cm'),
      head: computeSeriesVelocity(series.head, 'cm'),
    };

    // Build WHO reference curves covering baby's age range (for charting)
    const maxObservedAge = Math.max(
      ageInfo.correctedAgeApplicable && ageInfo.correctedAgeDays !== null
        ? ageInfo.correctedAgeDays
        : ageInfo.chronologicalAgeDays || 0,
      ...(series.weight.map((p) => (p.ageBasis === 'corrected' ? p.correctedAgeDays : p.chronologicalAgeDays) || 0)),
      ...(series.length.map((p) => (p.ageBasis === 'corrected' ? p.correctedAgeDays : p.chronologicalAgeDays) || 0)),
      ...(series.head.map((p) => (p.ageBasis === 'corrected' ? p.correctedAgeDays : p.chronologicalAgeDays) || 0)),
      30
    );
    const chartMaxAge = Math.min(WHO_MAX_DAYS, Math.max(91, Math.ceil(maxObservedAge * 1.15)));
    const referenceCurves = {
      weight: buildWhoReferenceCurves(baby && baby.sex, 'weight', 0, chartMaxAge, 20),
      length: buildWhoReferenceCurves(baby && baby.sex, 'length', 0, chartMaxAge, 20),
      head: buildWhoReferenceCurves(baby && baby.sex, 'head', 0, chartMaxAge, 20),
    };

    const daysSinceLatestWeight = latestWeight ? Math.max(0, Math.floor((safeNowMs - latestWeight.ms) / 86400000)) : null;
    const dataQuality = {
      totalValidEntries: timeline.length,
      invalidCount: invalidMeasurements.length,
      invalidMeasurements,
      duplicateCount,
      inconsistentCount: inconsistentMeasurements.length,
      inconsistentMeasurements,
      insufficientData: series.weight.length < 2 && series.length.length < 2 && series.head.length < 2,
      missingSexForWho: !baby || (baby.sex !== 'M' && baby.sex !== 'F'),
      staleWeight: daysSinceLatestWeight !== null && daysSinceLatestWeight > 30,
      daysSinceLatestWeight,
      pretermUsesCorrectedAge: Boolean(ageInfo.isPreterm && ageInfo.correctedAgeApplicable),
    };

    return {
      engineVersion: ENGINE_VERSION,
      generatedAt: new Date(safeNowMs).toISOString(),
      babyId: baby ? baby.id : null,
      age: ageInfo,
      whoReferenceSource: {
        category: 'who_reference_distribution',
        organization: 'WHO',
        title: 'WHO Child Growth Standards (2006, 0–60 months)',
        url: 'https://www.who.int/tools/child-growth-standards',
        approximation: WHO_APPROXIMATION,
        usesCorrectedAge: Boolean(ageInfo.isPreterm && ageInfo.correctedAgeApplicable),
      },
      latest: {
        weight: latestWeight,
        length: latestLength,
        head: latestHead,
      },
      series,
      velocities,
      weightChangeSinceBirth,
      referenceCurves,
      timeline: timeline.slice().reverse(),
      dataQuality,
    };
  }

  const api = {
    ENGINE_VERSION,
    WHO_MAX_DAYS,
    PERCENTILE_Z,
    WHO_APPROXIMATION,
    POSTURE_OFFSET_CM,
    evaluateWhoPoint,
    buildWhoReferenceCurves,
    analyzeGrowth,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.GrowthEngine = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
