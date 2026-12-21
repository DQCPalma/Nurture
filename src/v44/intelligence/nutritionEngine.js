/* Nurture V5.1 — Deterministic Local-First Nutrition Intelligence Engine
 *
 * Pure, offline, deterministic feeding analytics engine.
 * - Rolling 24-hour intake vs. calendar-day intake (timezone & DST accurate).
 * - Formula, expressed breast milk, direct breastfeeding, and mixed feeding.
 * - NEVER estimates breastfeeding volumes without measured data.
 * - Daily intake in ml and ml/kg using the latest valid weight measurement.
 * - Average feeding volume, frequency, and inter-feed intervals.
 * - 3-day, 7-day, 14-day, and 30-day trends with missing/incomplete day detection.
 * - Day/night feeding distribution.
 * - Historical intake and weight correlation (strictly descriptive, non-causal).
 * - Corrected age support for preterm infants (< 37 weeks gestation, up to 24 months).
 */
(function (root) {
  'use strict';

  const ENGINE_VERSION = '5.2.0';
  const FEED_METHODS = ['formula', 'expressed', 'breast', 'mixed'];
  const TREND_WINDOWS = [3, 7, 14, 30];
  const MIN_VALID_WEIGHT_G = 300;
  const MAX_VALID_WEIGHT_G = 40000;
  const STALE_WEIGHT_DAYS = 30;
  const DEFAULT_DAY_START_HOUR = 7;
  const DEFAULT_NIGHT_START_HOUR = 20;

  function resolveTimezone(tz) {
    const candidate = typeof tz === 'string' && tz.trim() ? tz.trim() : null;
    if (candidate) {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date(0));
        return candidate;
      } catch {
        // fall through to system or UTC
      }
    }
    try {
      const sys = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (sys) return sys;
    } catch {
      // ignore
    }
    return 'UTC';
  }

  function makePartsFormatter(timeZone) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
  }

  function getZonedParts(ms, formatter) {
    const parts = formatter.formatToParts(new Date(ms));
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = Number(p.value);
    }
    const hour = map.hour === 24 ? 0 : map.hour;
    return {
      year: map.year,
      month: map.month,
      day: map.day,
      hour,
      minute: map.minute,
      second: map.second,
      dayKey: `${String(map.year).padStart(4, '0')}-${String(map.month).padStart(2, '0')}-${String(map.day).padStart(2, '0')}`,
      localTime: `${String(hour).padStart(2, '0')}:${String(map.minute).padStart(2, '0')}`,
    };
  }

  function addCalendarDays(dayKey, deltaDays) {
    const [y, m, d] = dayKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  /**
   * Computes exact UTC epoch ms for local midnight (00:00:00) of `dayKey` in `timeZone`.
   * Converges accurately across DST transitions.
   */
  function localMidnightUtcMs(dayKey, formatter) {
    const [y, m, d] = dayKey.split('-').map(Number);
    const targetWallMs = Date.UTC(y, m - 1, d, 0, 0, 0);
    let guess = targetWallMs;
    for (let i = 0; i < 3; i++) {
      const p = getZonedParts(guess, formatter);
      const actualWallMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
      const diff = targetWallMs - actualWallMs;
      if (diff === 0) break;
      guess += diff;
    }
    return guess;
  }

  function getDayDurationHours(dayKey, formatter) {
    const start = localMidnightUtcMs(dayKey, formatter);
    const end = localMidnightUtcMs(addCalendarDays(dayKey, 1), formatter);
    return Math.round(((end - start) / 3600000) * 100) / 100;
  }

  /**
   * Parses gestational age string or number into total gestational days.
   * Supports e.g. "34s", "34+2", "35w 4d", "36 semanas", 34.
   */
  function parseGestationDays(gestation) {
    if (gestation == null || gestation === '') return null;
    if (typeof gestation === 'number' && Number.isFinite(gestation)) {
      if (gestation >= 22 && gestation <= 44) return Math.round(gestation * 7);
      return null;
    }
    const str = String(gestation).trim().toLowerCase();
    if (!str) return null;
    const matchPlus = str.match(/(\d{2})\s*(?:s|w|sem(?:anas?)?)?\s*\+\s*(\d)/);
    if (matchPlus) {
      const weeks = Number(matchPlus[1]);
      const days = Number(matchPlus[2]);
      if (weeks >= 22 && weeks <= 44 && days >= 0 && days <= 6) {
        return weeks * 7 + days;
      }
    }
    const matchWeeks = str.match(/(\d{2}(?:\.\d+)?)\s*(?:s|w|sem|weeks?|$)/);
    if (matchWeeks) {
      const weeks = Number(matchWeeks[1]);
      if (weeks >= 22 && weeks <= 44) return Math.round(weeks * 7);
    }
    return null;
  }

  function computeBabyAgeInfo(baby, nowMs) {
    const birthMs = baby && baby.birth ? Date.parse(baby.birth) : NaN;
    if (!Number.isFinite(birthMs) || birthMs > nowMs) {
      return {
        chronologicalAgeDays: null,
        correctedAgeDays: null,
        gestationWeeks: null,
        gestationDaysRemainder: null,
        isPreterm: false,
        correctedAgeApplicable: false,
      };
    }
    const chronologicalAgeDays = Math.floor((nowMs - birthMs) / 86400000);
    const gestTotalDays = parseGestationDays(baby.gestation);
    const isPreterm = gestTotalDays !== null && gestTotalDays < 37 * 7;
    const correctedAgeApplicable = isPreterm && chronologicalAgeDays < 730;
    const pretermOffsetDays = gestTotalDays !== null ? Math.max(0, 40 * 7 - gestTotalDays) : 0;
    const correctedAgeDays = correctedAgeApplicable
      ? Math.max(0, chronologicalAgeDays - pretermOffsetDays)
      : null;

    return {
      chronologicalAgeDays,
      correctedAgeDays,
      gestationWeeks: gestTotalDays !== null ? Math.floor(gestTotalDays / 7) : null,
      gestationDaysRemainder: gestTotalDays !== null ? gestTotalDays % 7 : null,
      isPreterm,
      correctedAgeApplicable,
    };
  }

  function normalizeMethod(rawMethod, fallbackMethod) {
    const m = String(rawMethod || fallbackMethod || '').toLowerCase().trim();
    if (FEED_METHODS.includes(m)) return m;
    if (m === 'breastfeeding' || m === 'peito' || m === 'pecho') return 'breast';
    if (m === 'bottle' || m === 'biberão' || m === 'biberon') return 'formula';
    return 'unknown';
  }

  function isNightHour(hour, dayStartHour, nightStartHour) {
    if (nightStartHour > dayStartHour) {
      return hour >= nightStartHour || hour < dayStartHour;
    }
    return hour >= nightStartHour && hour < dayStartHour;
  }

  function round1(n) {
    return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
  }

  function roundInt(n) {
    return Number.isFinite(n) ? Math.round(n) : null;
  }

  function emptyMethodBreakdown() {
    return {
      formula: { count: 0, ml: 0, unmeasuredCount: 0 },
      expressed: { count: 0, ml: 0, unmeasuredCount: 0 },
      breast: { count: 0, ml: 0, minutes: 0, unmeasuredCount: 0 },
      mixed: { count: 0, ml: 0, minutes: 0, unmeasuredCount: 0 },
      unknown: { count: 0, ml: 0, unmeasuredCount: 0 },
    };
  }

  function computeIntervals(sortedFeeds) {
    const intervals = [];
    for (let i = 1; i < sortedFeeds.length; i++) {
      const diffMin = (sortedFeeds[i].ms - sortedFeeds[i - 1].ms) / 60000;
      if (diffMin > 0 && diffMin <= 24 * 60) {
        intervals.push(diffMin);
      }
    }
    if (!intervals.length) {
      return { avgIntervalMin: null, minIntervalMin: null, maxIntervalMin: null, intervalCount: 0 };
    }
    const sum = intervals.reduce((a, b) => a + b, 0);
    return {
      avgIntervalMin: roundInt(sum / intervals.length),
      minIntervalMin: roundInt(Math.min(...intervals)),
      maxIntervalMin: roundInt(Math.max(...intervals)),
      intervalCount: intervals.length,
    };
  }

  function summarizeFeedList(feeds, latestWeightKg) {
    const sorted = [...feeds].sort((a, b) => a.ms - b.ms);
    const byMethod = emptyMethodBreakdown();
    let totalMl = 0;
    let measuredFeedCount = 0;
    let observedZeroCount = 0;
    let unmeasuredFeedCount = 0;
    let breastfeedCount = 0;
    let breastfeedMinutes = 0;
    let dayFeeds = 0;
    let nightFeeds = 0;
    let dayMl = 0;
    let nightMl = 0;

    for (const f of sorted) {
      const bucket = byMethod[f.method] || byMethod.unknown;
      bucket.count += 1;

      if (f.method === 'breast') {
        breastfeedCount += 1;
        if (f.minutes !== null && f.minutes > 0) {
          breastfeedMinutes += f.minutes;
          bucket.minutes = (bucket.minutes || 0) + f.minutes;
        }
      } else if (f.method === 'mixed' && f.minutes !== null && f.minutes > 0) {
        breastfeedMinutes += f.minutes;
        bucket.minutes = (bucket.minutes || 0) + f.minutes;
      }

      if (f.hasMeasuredMl) {
        totalMl += f.ml;
        measuredFeedCount += 1;
        bucket.ml += f.ml;
      } else if (f.isObservedZero) {
        observedZeroCount += 1;
      } else {
        unmeasuredFeedCount += 1;
        bucket.unmeasuredCount += 1;
      }

      if (f.isNight) {
        nightFeeds += 1;
        if (f.hasMeasuredMl) nightMl += f.ml;
      } else {
        dayFeeds += 1;
        if (f.hasMeasuredMl) dayMl += f.ml;
      }
    }

    const intervals = computeIntervals(sorted);
    const feedCount = sorted.length;
    const avgVolumeMl = measuredFeedCount > 0 ? round1(totalMl / measuredFeedCount) : null;
    const mlPerKg =
      latestWeightKg && latestWeightKg > 0 && measuredFeedCount > 0
        ? round1(totalMl / latestWeightKg)
        : null;
    const daySharePct = feedCount > 0 ? roundInt((dayFeeds / feedCount) * 100) : null;
    const nightSharePct = feedCount > 0 ? 100 - daySharePct : null;
    const intakeState =
      feedCount === 0
        ? 'missing'
        : measuredFeedCount > 0
          ? 'measured'
          : observedZeroCount > 0 && unmeasuredFeedCount === 0
            ? 'observed_zero'
            : 'unmeasured_only';

    return {
      feedCount,
      measuredFeedCount,
      observedZeroCount,
      unmeasuredFeedCount,
      hasUnmeasuredFeeds: unmeasuredFeedCount > 0,
      intakeState,
      totalMl: measuredFeedCount > 0 ? roundInt(totalMl) : observedZeroCount > 0 && unmeasuredFeedCount === 0 ? 0 : null,
      avgVolumeMl,
      mlPerKg,
      breastfeedCount,
      breastfeedMinutes: roundInt(breastfeedMinutes),
      dayFeeds,
      nightFeeds,
      dayMl: roundInt(dayMl),
      nightMl: roundInt(nightMl),
      daySharePct,
      nightSharePct,
      avgIntervalMin: intervals.avgIntervalMin,
      minIntervalMin: intervals.minIntervalMin,
      maxIntervalMin: intervals.maxIntervalMin,
      byMethod,
      recordIds: sorted.map((f) => f.id),
    };
  }

  /**
   * Main entry point: analyzes feeding & weight history for one baby.
   *
   * @param {Object} input
   * @param {Object|null} input.baby - BabyProfile ({ id, name, birth, sex, gestation, feeding })
   * @param {Array} input.records - Array of CareRecordItem (feeds + growth measurements)
   * @param {string|number|Date} [input.now] - Reference timestamp (defaults to Date.now())
   * @param {string} [input.timezone] - IANA timezone (defaults to system timezone or UTC)
   * @param {number} [input.dayStartHour=7] - Local hour when daytime starts
   * @param {number} [input.nightStartHour=20] - Local hour when nighttime starts
   */
  function analyzeNutrition(input) {
    const cfg = input || {};
    const baby = cfg.baby || null;
    const nowMs = cfg.now !== undefined && cfg.now !== null ? new Date(cfg.now).getTime() : Date.now();
    const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
    const timezone = resolveTimezone(cfg.timezone);
    const formatter = makePartsFormatter(timezone);
    const dayStartHour = Number.isInteger(cfg.dayStartHour) ? cfg.dayStartHour : DEFAULT_DAY_START_HOUR;
    const nightStartHour = Number.isInteger(cfg.nightStartHour) ? cfg.nightStartHour : DEFAULT_NIGHT_START_HOUR;

    const allRecords = Array.isArray(cfg.records) ? cfg.records : [];
    // Strict baby isolation: never include records belonging to another baby or missing an explicit baby id when a baby is selected.
    const babyRecords = baby && baby.id
      ? allRecords.filter((r) => (r.babyId ?? r.baby) === baby.id)
      : [];

    const age = computeBabyAgeInfo(baby, safeNowMs);
    const birthMs = baby && baby.birth ? Date.parse(baby.birth) : NaN;
    const birthDayKey = Number.isFinite(birthMs) && birthMs <= safeNowMs ? getZonedParts(birthMs, formatter).dayKey : null;
    const nowParts = getZonedParts(safeNowMs, formatter);
    const todayKey = nowParts.dayKey;
    const todayStartMs = localMidnightUtcMs(todayKey, formatter);
    const todayDurationHours = getDayDurationHours(todayKey, formatter);
    const elapsedHoursToday = round1(Math.max(0, Math.min(todayDurationHours, (safeNowMs - todayStartMs) / 3600000)));
    const isTodayPartial = elapsedHoursToday < Math.max(20, todayDurationHours - 2);

    // 1. Parse and validate weight measurements (chronological, <= now)
    const weights = babyRecords
      .filter((r) => (r.type === 'growth' || r.collection === 'growth_measurements') && r.at)
      .map((r) => {
        const ms = Date.parse(r.at);
        const w = typeof r.weight_g === 'number' ? r.weight_g : Number(r.weight_g);
        if (!Number.isFinite(ms) || ms > safeNowMs) return null;
        if (!Number.isFinite(w) || w < MIN_VALID_WEIGHT_G || w > MAX_VALID_WEIGHT_G) return null;
        const p = getZonedParts(ms, formatter);
        return {
          id: r.id || `w-${ms}`,
          at: new Date(ms).toISOString(),
          ms,
          dayKey: p.dayKey,
          weightG: Math.round(w),
          weightKg: Math.round((w / 1000) * 1000) / 1000,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.ms - b.ms);

    const latestWeightRaw = weights.length ? weights[weights.length - 1] : null;
    const latestWeight = latestWeightRaw
      ? {
          ...latestWeightRaw,
          daysSinceWeight: Math.max(0, Math.floor((safeNowMs - latestWeightRaw.ms) / 86400000)),
          isStale: (safeNowMs - latestWeightRaw.ms) / 86400000 > STALE_WEIGHT_DAYS,
        }
      : null;
    const latestWeightKg = latestWeight ? latestWeight.weightKg : null;

    // 2. Parse and normalize feed records (<= now)
    const feeds = babyRecords
      .filter((r) => r.type === 'feed' && r.at)
      .map((r) => {
        const ms = Date.parse(r.at);
        if (!Number.isFinite(ms) || ms > safeNowMs) return null;
        const method = normalizeMethod(r.method, baby && baby.feeding);
        // Never estimate breastfeeding volumes without measured data:
        // Positive finite ml -> measured; explicit 0 -> observed zero; null/empty -> unmeasured.
        const rawMl = r.ml != null && r.ml !== '' ? Number(r.ml) : null;
        const hasMeasuredMl = typeof rawMl === 'number' && Number.isFinite(rawMl) && rawMl > 0;
        const isObservedZero = typeof rawMl === 'number' && Number.isFinite(rawMl) && rawMl === 0;
        const rawMin = r.minutes != null && r.minutes !== '' ? Number(r.minutes) : null;
        const minutes = typeof rawMin === 'number' && Number.isFinite(rawMin) && rawMin > 0 ? rawMin : null;
        const p = getZonedParts(ms, formatter);
        return {
          id: r.id || `f-${ms}`,
          at: new Date(ms).toISOString(),
          ms,
          dayKey: p.dayKey,
          localTime: p.localTime,
          localHour: p.hour,
          isNight: isNightHour(p.hour, dayStartHour, nightStartHour),
          method,
          ml: hasMeasuredMl ? rawMl : isObservedZero ? 0 : null,
          hasMeasuredMl,
          isObservedZero,
          unmeasured: !hasMeasuredMl && !isObservedZero,
          minutes,
          note: r.note || '',
          caregiver: r.caregiver || '',
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.ms - b.ms);

    // 3. Rolling 24h vs Calendar Today
    const rollingStartMs = safeNowMs - 24 * 3600 * 1000;
    const rollingFeeds = feeds.filter((f) => f.ms > rollingStartMs && f.ms <= safeNowMs);
    const todayFeeds = feeds.filter((f) => f.dayKey === todayKey);

    const rolling24h = {
      category: 'observed_measurement',
      windowStartIso: new Date(rollingStartMs).toISOString(),
      windowEndIso: new Date(safeNowMs).toISOString(),
      durationHours: 24,
      ...summarizeFeedList(rollingFeeds, latestWeightKg),
    };

    const calendarToday = {
      category: 'observed_measurement',
      dayKey: todayKey,
      dayDurationHours: todayDurationHours,
      elapsedHours: elapsedHoursToday,
      isPartialDay: isTodayPartial,
      ...summarizeFeedList(todayFeeds, latestWeightKg),
    };

    // 4. Build 30-day daily series (covering 3d, 7d, 14d, 30d)
    const maxDays = 30;
    const feedsByDay = new Map();
    for (const f of feeds) {
      if (!feedsByDay.has(f.dayKey)) feedsByDay.set(f.dayKey, []);
      feedsByDay.get(f.dayKey).push(f);
    }

    // Helper: latest valid weight on or before end of dayKey — NEVER uses future weight measurements.
    function weightForDay(dayKey) {
      const endMs = localMidnightUtcMs(addCalendarDays(dayKey, 1), formatter);
      let chosen = null;
      for (const w of weights) {
        if (w.ms <= endMs) chosen = w;
        else break;
      }
      return chosen ? chosen.weightKg : null;
    }

    const dailySeries30 = [];
    const dstTransitionDays = [];
    for (let offset = maxDays - 1; offset >= 0; offset--) {
      const dayKey = addCalendarDays(todayKey, -offset);
      const isPreBirth = Boolean(birthDayKey && dayKey < birthDayKey);
      const dayFeedsList = isPreBirth ? [] : (feedsByDay.get(dayKey) || []);
      const dayDur = getDayDurationHours(dayKey, formatter);
      if (!isPreBirth && Math.abs(dayDur - 24) >= 0.5) dstTransitionDays.push({ dayKey, durationHours: dayDur });

      const wKg = isPreBirth ? null : weightForDay(dayKey);
      const summary = summarizeFeedList(dayFeedsList, wKg);

      // Never classify a day as clinically "complete" solely because it has >= 3 feeds.
      // Use honest observational statuses: pre_birth | missing | partial_today | limited | observed.
      let status = 'observed';
      if (isPreBirth) {
        status = 'pre_birth';
      } else if (dayFeedsList.length === 0) {
        status = 'missing';
      } else if (dayKey === todayKey && isTodayPartial) {
        status = 'partial_today';
      } else {
        const spanHours =
          dayFeedsList.length >= 2
            ? (dayFeedsList[dayFeedsList.length - 1].ms - dayFeedsList[0].ms) / 3600000
            : 0;
        if (dayFeedsList.length <= 2 || spanHours < 8) {
          status = 'limited';
        }
      }

      dailySeries30.push({
        dayKey,
        dayDurationHours: dayDur,
        isToday: dayKey === todayKey,
        isPreBirth,
        weightKgUsed: wKg,
        status,
        ...summary,
        intakeState: isPreBirth ? 'pre_birth' : summary.intakeState,
      });
    }

    // 5. Multi-period trends (3d, 7d, 14d, 30d)
    const trends = {};
    for (const days of TREND_WINDOWS) {
      const slice = dailySeries30.slice(dailySeries30.length - days);
      const eligibleSlice = slice.filter((d) => !d.isPreBirth);
      const preBirthDaysCount = slice.length - eligibleSlice.length;
      const periodFeeds = feeds.filter((f) => f.dayKey >= slice[0].dayKey && f.dayKey <= todayKey && (!birthDayKey || f.dayKey >= birthDayKey));
      const periodSummary = summarizeFeedList(periodFeeds, latestWeightKg);

      const daysWithData = eligibleSlice.filter((d) => d.feedCount > 0);
      const observedDays = eligibleSlice.filter((d) => d.status === 'observed');
      const missingDays = eligibleSlice.filter((d) => d.status === 'missing');
      const incompleteDays = eligibleSlice.filter((d) => d.status === 'partial_today' || d.status === 'limited');

      // Use full-day observed days for daily averages when available so a partial "today" never drags averages down
      const avgBasisDays = observedDays.length > 0 ? observedDays : daysWithData;
      const measuredBasisDays = avgBasisDays.filter((d) => d.measuredFeedCount > 0);
      const avgDailyMl = measuredBasisDays.length > 0
        ? roundInt(measuredBasisDays.reduce((s, d) => s + (d.totalMl || 0), 0) / measuredBasisDays.length)
        : null;
      const avgDailyFeeds = avgBasisDays.length > 0
        ? round1(avgBasisDays.reduce((s, d) => s + d.feedCount, 0) / avgBasisDays.length)
        : null;
      const mlPerKgBasisDays = measuredBasisDays.filter((d) => d.mlPerKg !== null);
      const avgDailyMlPerKg =
        mlPerKgBasisDays.length > 0
          ? round1(mlPerKgBasisDays.reduce((s, d) => s + d.mlPerKg, 0) / mlPerKgBasisDays.length)
          : null;
      const avgNightFeedsPerDay = avgBasisDays.length > 0
        ? round1(avgBasisDays.reduce((s, d) => s + d.nightFeeds, 0) / avgBasisDays.length)
        : null;

      // Compare recent half vs prior half of observed days for trend direction
      let deltaMlPct = null;
      let deltaVolumePct = null;
      let deltaNightFeeds = null;
      if (measuredBasisDays.length >= 4) {
        const mid = Math.floor(measuredBasisDays.length / 2);
        const prior = measuredBasisDays.slice(0, mid);
        const recent = measuredBasisDays.slice(mid);
        const priorAvg = prior.reduce((s, d) => s + (d.totalMl || 0), 0) / prior.length;
        const recentAvg = recent.reduce((s, d) => s + (d.totalMl || 0), 0) / recent.length;
        if (priorAvg > 0) deltaMlPct = round1(((recentAvg - priorAvg) / priorAvg) * 100);

        const priorFeeds = prior.reduce((s, d) => s + d.measuredFeedCount, 0);
        const recentFeeds = recent.reduce((s, d) => s + d.measuredFeedCount, 0);
        if (priorFeeds >= 2 && recentFeeds >= 2) {
          const priorVol = prior.reduce((s, d) => s + (d.totalMl || 0), 0) / priorFeeds;
          const recentVol = recent.reduce((s, d) => s + (d.totalMl || 0), 0) / recentFeeds;
          if (priorVol > 0) deltaVolumePct = round1(((recentVol - priorVol) / priorVol) * 100);
        }
      }
      if (avgBasisDays.length >= 4) {
        const mid = Math.floor(avgBasisDays.length / 2);
        const priorN = avgBasisDays.slice(0, mid).reduce((s, d) => s + d.nightFeeds, 0) / mid;
        const recentN = avgBasisDays.slice(mid).reduce((s, d) => s + d.nightFeeds, 0) / (avgBasisDays.length - mid);
        deltaNightFeeds = round1(recentN - priorN);
      }

      const insufficientData = daysWithData.length < Math.min(2, Math.max(1, eligibleSlice.length)) || periodFeeds.length < 3;
      const incompleteObservationPeriod =
        missingDays.length > 0 || incompleteDays.length > 0 || preBirthDaysCount > 0 || periodSummary.hasUnmeasuredFeeds;

      trends[`${days}d`] = {
        category: 'statistical_trend',
        days,
        eligibleDaysCount: eligibleSlice.length,
        preBirthDaysCount,
        startDayKey: slice[0].dayKey,
        endDayKey: todayKey,
        daysWithDataCount: daysWithData.length,
        observedDaysCount: observedDays.length,
        completeDaysCount: observedDays.length, // backward-compatible alias (observational, not clinical completeness)
        missingDaysCount: missingDays.length,
        incompleteDaysCount: incompleteDays.length,
        incompleteObservationPeriod,
        avgBasis: observedDays.length > 0 ? 'observed_days' : 'days_with_data',
        insufficientData,
        avgDailyMl,
        avgDailyFeeds,
        avgDailyMlPerKg,
        avgNightFeedsPerDay,
        deltaMlPct,
        deltaVolumePct,
        deltaNightFeeds,
        ...periodSummary,
        dailySeries: slice,
      };
    }

    // 6. Historical intake & weight correlation (descriptive paired series)
    const weightIntakePairs = weights.map((w, idx) => {
      const windowStartMs = w.ms - 7 * 86400000;
      const precedingFeeds = feeds.filter((f) => f.ms > windowStartMs && f.ms <= w.ms);
      const dayTotals = new Map();
      let hadUnmeasured = false;
      for (const f of precedingFeeds) {
        if (!dayTotals.has(f.dayKey)) dayTotals.set(f.dayKey, { ml: 0, measured: 0, total: 0 });
        const b = dayTotals.get(f.dayKey);
        b.total += 1;
        if (f.hasMeasuredMl) {
          b.ml += f.ml;
          b.measured += 1;
        } else {
          hadUnmeasured = true;
        }
      }
      const measuredDays = [...dayTotals.values()].filter((d) => d.measured > 0);
      const avgDailyMl7d = measuredDays.length > 0
        ? roundInt(measuredDays.reduce((s, d) => s + d.ml, 0) / measuredDays.length)
        : null;
      const avgMlPerKg7d = avgDailyMl7d !== null && w.weightKg > 0 ? round1(avgDailyMl7d / w.weightKg) : null;

      let gainGPerDay = null;
      if (idx > 0) {
        const prev = weights[idx - 1];
        const deltaDays = (w.ms - prev.ms) / 86400000;
        if (deltaDays >= 2) {
          gainGPerDay = round1((w.weightG - prev.weightG) / deltaDays);
        }
      }

      return {
        weightId: w.id,
        at: w.at,
        dayKey: w.dayKey,
        weightG: w.weightG,
        weightKg: w.weightKg,
        precedingDaysWithData: dayTotals.size,
        avgDailyMl7d,
        avgMlPerKg7d,
        hadUnmeasuredFeeds: hadUnmeasured,
        gainGPerDaySincePrev: gainGPerDay,
      };
    });

    let overallWeightGainGPerDay = null;
    if (weights.length >= 2) {
      const first = weights[0];
      const last = weights[weights.length - 1];
      const deltaDays = (last.ms - first.ms) / 86400000;
      if (deltaDays >= 2) {
        overallWeightGainGPerDay = round1((last.weightG - first.weightG) / deltaDays);
      }
    }

    const weightCorrelation = {
      category: 'statistical_trend',
      hasEnoughWeightPoints: weights.length >= 2,
      weightPointsCount: weights.length,
      overallWeightGainGPerDay,
      pairs: weightIntakePairs,
    };

    // 7. Feeding timeline (last 30 days, newest first for UI, with interval from previous feed)
    const thirtyDayStartKey = dailySeries30[0].dayKey;
    const recentFeedsAsc = feeds.filter((f) => f.dayKey >= thirtyDayStartKey);
    const timeline = [];
    for (let i = 0; i < recentFeedsAsc.length; i++) {
      const f = recentFeedsAsc[i];
      const prev = i > 0 ? recentFeedsAsc[i - 1] : null;
      const intervalFromPrevMin = prev ? roundInt((f.ms - prev.ms) / 60000) : null;
      timeline.push({
        id: f.id,
        at: f.at,
        dayKey: f.dayKey,
        localTime: f.localTime,
        isNight: f.isNight,
        method: f.method,
        ml: f.ml,
        minutes: f.minutes,
        unmeasured: f.unmeasured,
        intervalFromPrevMin: intervalFromPrevMin !== null && intervalFromPrevMin <= 24 * 60 ? intervalFromPrevMin : null,
        note: f.note,
        caregiver: f.caregiver,
      });
    }
    timeline.reverse();

    // 8. Data quality & measurement uncertainty summary (based on 7d window + weight state)
    const t7 = trends['7d'];
    const flags = [];
    if (!latestWeight) flags.push('no_weight');
    else if (latestWeight.isStale) flags.push('stale_weight');
    if (t7.hasUnmeasuredFeeds) flags.push('unmeasured_breastfeeds');
    if (t7.missingDaysCount > 0) flags.push('missing_days');
    if (isTodayPartial) flags.push('incomplete_today');
    if (t7.insufficientData) flags.push('insufficient_history');
    if (dstTransitionDays.length > 0) flags.push('dst_day_in_window');

    const observedNonTodayDays = dailySeries30.slice(-7, -1).filter((d) => !d.isPreBirth);
    const loggedNonToday = observedNonTodayDays.filter((d) => d.status === 'observed').length;
    const completenessScore = observedNonTodayDays.length > 0
      ? roundInt((loggedNonToday / observedNonTodayDays.length) * 100)
      : null;

    const activeFeedingModes = FEED_METHODS.filter(
      (m) => t7.byMethod[m] && t7.byMethod[m].count > 0
    );
    if (!activeFeedingModes.length && baby && FEED_METHODS.includes(baby.feeding)) {
      activeFeedingModes.push(baby.feeding);
    }

    const dataQuality = {
      flags,
      missingWeight: !latestWeight,
      staleWeight: Boolean(latestWeight && latestWeight.isStale),
      unmeasuredFeeds7d: t7.unmeasuredFeedCount,
      missingDays7d: t7.missingDaysCount,
      incompleteDays7d: t7.incompleteDaysCount,
      insufficientData7d: t7.insufficientData,
      completenessScore,
      dstTransitionDays,
    };

    return {
      engineVersion: ENGINE_VERSION,
      generatedAt: new Date(safeNowMs).toISOString(),
      timezone,
      dayBoundary: { dayStartHour, nightStartHour },
      babyId: baby ? baby.id : null,
      age,
      activeFeedingModes,
      latestWeight,
      rolling24h,
      calendarToday,
      trends,
      weightCorrelation,
      timeline,
      dataQuality,
    };
  }

  const api = {
    ENGINE_VERSION,
    FEED_METHODS,
    TREND_WINDOWS,
    resolveTimezone,
    parseGestationDays,
    computeBabyAgeInfo,
    analyzeNutrition,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.NutritionEngine = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
