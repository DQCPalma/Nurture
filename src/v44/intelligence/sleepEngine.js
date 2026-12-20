/* Nurture V5.2 — Deterministic Local-First Sleep Intelligence Engine
 *
 * Strictly descriptive local sleep analytics:
 * - Rolling 24-hour and calendar-day total recorded sleep (timezone & DST accurate).
 * - Daytime vs. nighttime sleep (splitting sessions across day/night boundaries).
 * - Episode counts, average duration, longest recorded sleep interval, and gaps between recorded sleeps.
 *   A gap is NOT confirmed awake time: an unlogged nap looks identical (V5.3; `wakeWindows` is a legacy field name).
 * - 3/7/14/30-day trends excluding pre-birth days.
 * - Detects and merges overlapping sessions without double-counting, and supports ongoing sleep timers.
 * - Never prescribes sleep training, advises skipping feeds, or makes unsafe sleep recommendations.
 */
(function (root) {
  'use strict';

  const NutritionEngine =
    (typeof require === 'function' ? require('./nutritionEngine.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.NutritionEngine);

  const ENGINE_VERSION = '5.2.0';
  const TREND_WINDOWS = [3, 7, 14, 30];
  const DEFAULT_DAY_START = 7;
  const DEFAULT_NIGHT_START = 20;
  const MAX_PLAUSIBLE_EPISODE_MIN = 20 * 60;

  function round1(n) {
    return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
  }
  function roundInt(n) {
    return Number.isFinite(n) ? Math.round(n) : null;
  }

  function makeFormatter(timeZone) {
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

  function zonedParts(ms, fmt) {
    const parts = fmt.formatToParts(new Date(ms));
    const m = {};
    for (const p of parts) {
      if (p.type !== 'literal') m[p.type] = Number(p.value);
    }
    const hour = m.hour === 24 ? 0 : m.hour;
    return {
      year: m.year,
      month: m.month,
      day: m.day,
      hour,
      minute: m.minute,
      dayKey: `${String(m.year).padStart(4, '0')}-${String(m.month).padStart(2, '0')}-${String(m.day).padStart(2, '0')}`,
      localTime: `${String(hour).padStart(2, '0')}:${String(m.minute).padStart(2, '0')}`,
    };
  }

  function addDays(dayKey, delta) {
    const [y, mo, d] = dayKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, mo - 1, d + delta));
    return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  function localMidnightUtcMs(dayKey, fmt) {
    const [y, mo, d] = dayKey.split('-').map(Number);
    const target = Date.UTC(y, mo - 1, d, 0, 0, 0);
    let guess = target;
    for (let i = 0; i < 3; i++) {
      const p = zonedParts(guess, fmt);
      const actual = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, 0);
      const diff = target - actual;
      if (diff === 0) break;
      guess += diff;
    }
    return guess;
  }

  function isNight(hour, dayStart, nightStart) {
    return nightStart > dayStart ? hour >= nightStart || hour < dayStart : hour >= nightStart && hour < dayStart;
  }

  /**
   * Merges overlapping [startMs, endMs] intervals so overlapping sleep logs are never double-counted.
   */
  function mergeIntervals(intervals) {
    if (!intervals.length) return { merged: [], overlapCount: 0 };
    const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs);
    const merged = [{ startMs: sorted[0].startMs, endMs: sorted[0].endMs }];
    let overlapCount = 0;
    for (let i = 1; i < sorted.length; i++) {
      const cur = sorted[i];
      const prev = merged[merged.length - 1];
      if (cur.startMs < prev.endMs) {
        overlapCount += 1;
        if (cur.endMs > prev.endMs) prev.endMs = cur.endMs;
      } else {
        merged.push({ startMs: cur.startMs, endMs: cur.endMs });
      }
    }
    return { merged, overlapCount };
  }

  /**
   * Accumulates exact daytime vs. nighttime minutes inside [winStartMs, winEndMs] from merged intervals
   * in 5-minute or exact-boundary slices (accurate across DST and midnight transitions).
   */
  function splitDayNightInWindow(mergedIntervals, winStartMs, winEndMs, fmt, dayStart, nightStart) {
    let dayMin = 0;
    let nightMin = 0;
    for (const iv of mergedIntervals) {
      const s = Math.max(iv.startMs, winStartMs);
      const e = Math.min(iv.endMs, winEndMs);
      if (e <= s) continue;
      // Step by hour boundaries (max ~24 steps per episode)
      let cursor = s;
      while (cursor < e) {
        const p = zonedParts(cursor, fmt);
        const nextStep = Math.min(e, cursor + Math.max(60000, (60 - p.minute) * 60000));
        const mins = (nextStep - cursor) / 60000;
        if (isNight(p.hour, dayStart, nightStart)) nightMin += mins;
        else dayMin += mins;
        cursor = nextStep;
      }
    }
    return {
      totalMin: roundInt(dayMin + nightMin),
      dayMin: roundInt(dayMin),
      nightMin: roundInt(nightMin),
    };
  }

  // Gaps between recorded episodes only describe the log. They never confirm that the baby was awake.
  const GAP_MEANING = { interpretation: 'gap_between_recorded_sleep', confirmedAwake: false };

  function computeWakeWindows(mergedIntervals, winStartMs, winEndMs) {
    const inside = mergedIntervals.filter((iv) => iv.endMs > winStartMs && iv.startMs < winEndMs);
    const wakes = [];
    for (let i = 1; i < inside.length; i++) {
      const gapMin = (inside[i].startMs - inside[i - 1].endMs) / 60000;
      if (gapMin >= 5 && gapMin <= 12 * 60) {
        wakes.push(gapMin);
      }
    }
    if (!wakes.length) {
      return { avgWakeMin: null, minWakeMin: null, maxWakeMin: null, count: 0, ...GAP_MEANING };
    }
    return {
      avgWakeMin: roundInt(wakes.reduce((a, b) => a + b, 0) / wakes.length),
      minWakeMin: roundInt(Math.min(...wakes)),
      maxWakeMin: roundInt(Math.max(...wakes)),
      count: wakes.length,
      ...GAP_MEANING,
    };
  }

  function analyzeSleep(input) {
    const cfg = input || {};
    const baby = cfg.baby || null;
    const nowMs = cfg.now !== undefined && cfg.now !== null ? new Date(cfg.now).getTime() : Date.now();
    const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
    const timezone = NutritionEngine ? NutritionEngine.resolveTimezone(cfg.timezone) : 'UTC';
    const fmt = makeFormatter(timezone);
    const dayStart = Number.isInteger(cfg.dayStartHour) ? cfg.dayStartHour : DEFAULT_DAY_START;
    const nightStart = Number.isInteger(cfg.nightStartHour) ? cfg.nightStartHour : DEFAULT_NIGHT_START;

    const allRecords = Array.isArray(cfg.records) ? cfg.records : [];
    const babyRecords = baby && baby.id
      ? allRecords.filter((r) => (r.babyId ?? r.baby) === baby.id)
      : [];

    const birthMs = baby && baby.birth ? Date.parse(baby.birth) : NaN;
    const birthDayKey = Number.isFinite(birthMs) && birthMs <= safeNowMs ? zonedParts(birthMs, fmt).dayKey : null;
    const todayKey = zonedParts(safeNowMs, fmt).dayKey;
    const todayStartMs = localMidnightUtcMs(todayKey, fmt);
    const tomorrowStartMs = localMidnightUtcMs(addDays(todayKey, 1), fmt);
    const todayDurationHours = round1((tomorrowStartMs - todayStartMs) / 3600000);
    const elapsedHoursToday = round1(Math.max(0, Math.min(todayDurationHours, (safeNowMs - todayStartMs) / 3600000)));
    const isTodayPartial = elapsedHoursToday < Math.max(20, todayDurationHours - 2);

    const invalidEpisodes = [];
    const episodes = [];

    for (const r of babyRecords) {
      if (r.type !== 'sleep' || !r.at) continue;
      const startMs = Date.parse(r.at);
      const mins = r.minutes != null && r.minutes !== '' ? Number(r.minutes) : NaN;
      if (!Number.isFinite(startMs) || startMs > safeNowMs) {
        invalidEpisodes.push({ id: r.id, reason: 'invalid_or_future_timestamp' });
        continue;
      }
      if (!Number.isFinite(mins) || mins <= 0 || mins > MAX_PLAUSIBLE_EPISODE_MIN) {
        invalidEpisodes.push({ id: r.id, reason: 'invalid_duration' });
        continue;
      }
      const endMs = Math.min(safeNowMs, startMs + mins * 60000);
      const p = zonedParts(startMs, fmt);
      episodes.push({
        id: r.id || `sl-${startMs}`,
        startMs,
        endMs,
        startIso: new Date(startMs).toISOString(),
        endIso: new Date(endMs).toISOString(),
        dayKey: p.dayKey,
        localTime: p.localTime,
        minutes: roundInt((endMs - startMs) / 60000),
        ongoing: false,
        note: r.note || '',
      });
    }

    // Optional ongoing sleep timer
    let ongoingSession = null;
    if (cfg.activeSleepStartIso) {
      const osMs = Date.parse(cfg.activeSleepStartIso);
      if (Number.isFinite(osMs) && osMs <= safeNowMs && (safeNowMs - osMs) / 60000 <= MAX_PLAUSIBLE_EPISODE_MIN) {
        const mins = Math.max(1, Math.round((safeNowMs - osMs) / 60000));
        const p = zonedParts(osMs, fmt);
        ongoingSession = {
          id: `ongoing-${osMs}`,
          startMs: osMs,
          endMs: safeNowMs,
          startIso: new Date(osMs).toISOString(),
          endIso: new Date(safeNowMs).toISOString(),
          dayKey: p.dayKey,
          localTime: p.localTime,
          minutes: mins,
          ongoing: true,
          note: '',
        };
        episodes.push(ongoingSession);
      }
    }

    episodes.sort((a, b) => a.startMs - b.startMs);
    const { merged, overlapCount } = mergeIntervals(episodes);

    function summarizeWindow(winStartMs, winEndMs) {
      const split = splitDayNightInWindow(merged, winStartMs, winEndMs, fmt, dayStart, nightStart);
      const epsInWin = episodes.filter((ep) => ep.endMs > winStartMs && ep.startMs < winEndMs);
      const clippedDurations = epsInWin.map((ep) =>
        roundInt((Math.min(ep.endMs, winEndMs) - Math.max(ep.startMs, winStartMs)) / 60000)
      ).filter((m) => m > 0);
      const longestEpisodeMin = clippedDurations.length ? Math.max(...clippedDurations) : null;
      const avgEpisodeMin = clippedDurations.length
        ? roundInt(clippedDurations.reduce((a, b) => a + b, 0) / clippedDurations.length)
        : null;
      const wakes = computeWakeWindows(merged, winStartMs, winEndMs);
      return {
        episodeCount: epsInWin.length,
        totalMin: epsInWin.length > 0 ? split.totalMin : null,
        dayMin: epsInWin.length > 0 ? split.dayMin : null,
        nightMin: epsInWin.length > 0 ? split.nightMin : null,
        longestEpisodeMin,
        avgEpisodeMin,
        wakeWindows: wakes,
        hasOngoing: epsInWin.some((e) => e.ongoing),
        recordIds: epsInWin.map((e) => e.id),
      };
    }

    const rolling24h = {
      category: 'observed_measurement',
      windowStartIso: new Date(safeNowMs - 24 * 3600000).toISOString(),
      windowEndIso: new Date(safeNowMs).toISOString(),
      ...summarizeWindow(safeNowMs - 24 * 3600000, safeNowMs),
    };

    const calendarToday = {
      category: 'observed_measurement',
      dayKey: todayKey,
      elapsedHours: elapsedHoursToday,
      dayDurationHours: todayDurationHours,
      isPartialDay: isTodayPartial,
      ...summarizeWindow(todayStartMs, safeNowMs),
    };

    // 30-day daily series (excluding pre-birth days from missing stats)
    const dailySeries30 = [];
    for (let offset = 29; offset >= 0; offset--) {
      const dk = addDays(todayKey, -offset);
      const isPreBirth = Boolean(birthDayKey && dk < birthDayKey);
      const dStart = localMidnightUtcMs(dk, fmt);
      const dEnd = dk === todayKey ? safeNowMs : localMidnightUtcMs(addDays(dk, 1), fmt);
      const sum = isPreBirth
        ? { episodeCount: 0, totalMin: null, dayMin: null, nightMin: null, longestEpisodeMin: null, avgEpisodeMin: null, wakeWindows: { avgWakeMin: null, minWakeMin: null, maxWakeMin: null, count: 0, ...GAP_MEANING }, hasOngoing: false, recordIds: [] }
        : summarizeWindow(dStart, dEnd);

      let status = 'observed';
      if (isPreBirth) status = 'pre_birth';
      else if (sum.episodeCount === 0) status = 'missing';
      else if (dk === todayKey && isTodayPartial) status = 'partial_today';

      dailySeries30.push({
        dayKey: dk,
        isToday: dk === todayKey,
        isPreBirth,
        status,
        ...sum,
      });
    }

    const trends = {};
    for (const days of TREND_WINDOWS) {
      const slice = dailySeries30.slice(dailySeries30.length - days);
      const eligible = slice.filter((d) => !d.isPreBirth);
      const withData = eligible.filter((d) => d.episodeCount > 0);
      const observedFull = eligible.filter((d) => d.status === 'observed');
      const missingDays = eligible.filter((d) => d.status === 'missing');
      const basis = observedFull.length > 0 ? observedFull : withData;

      const avgDailyMin = basis.length > 0
        ? roundInt(basis.reduce((s, d) => s + (d.totalMin || 0), 0) / basis.length)
        : null;
      const avgDayMin = basis.length > 0
        ? roundInt(basis.reduce((s, d) => s + (d.dayMin || 0), 0) / basis.length)
        : null;
      const avgNightMin = basis.length > 0
        ? roundInt(basis.reduce((s, d) => s + (d.nightMin || 0), 0) / basis.length)
        : null;
      const avgEpisodesPerDay = basis.length > 0
        ? round1(basis.reduce((s, d) => s + d.episodeCount, 0) / basis.length)
        : null;
      const longestList = withData.map((d) => d.longestEpisodeMin).filter((x) => x !== null);
      const longestStretchMin = longestList.length ? Math.max(...longestList) : null;
      const wakeVals = withData.map((d) => d.wakeWindows.avgWakeMin).filter((x) => x !== null);
      const avgWakeMin = wakeVals.length ? roundInt(wakeVals.reduce((a, b) => a + b, 0) / wakeVals.length) : null;

      let deltaSleepPct = null;
      if (basis.length >= 4) {
        const mid = Math.floor(basis.length / 2);
        const prior = basis.slice(0, mid).reduce((s, d) => s + (d.totalMin || 0), 0) / mid;
        const recent = basis.slice(mid).reduce((s, d) => s + (d.totalMin || 0), 0) / (basis.length - mid);
        if (prior > 0) deltaSleepPct = round1(((recent - prior) / prior) * 100);
      }

      trends[`${days}d`] = {
        category: 'statistical_trend',
        days,
        eligibleDaysCount: eligible.length,
        preBirthDaysCount: slice.length - eligible.length,
        daysWithDataCount: withData.length,
        observedDaysCount: observedFull.length,
        missingDaysCount: missingDays.length,
        insufficientData: withData.length < Math.min(2, Math.max(1, eligible.length)),
        incompleteObservationPeriod: missingDays.length > 0 || isTodayPartial,
        avgDailyMin,
        avgDayMin,
        avgNightMin,
        avgEpisodesPerDay,
        longestStretchMin,
        avgWakeMin,
        ...GAP_MEANING,
        deltaSleepPct,
        dailySeries: slice,
        recordIds: withData.flatMap((d) => d.recordIds),
      };
    }

    return {
      engineVersion: ENGINE_VERSION,
      generatedAt: new Date(safeNowMs).toISOString(),
      timezone,
      dayBoundary: { dayStartHour: dayStart, nightStartHour: nightStart },
      babyId: baby ? baby.id : null,
      ongoingSession,
      rolling24h,
      calendarToday,
      trends,
      timeline: episodes.slice().reverse().slice(0, 40),
      dataQuality: {
        overlapCount,
        invalidCount: invalidEpisodes.length,
        invalidEpisodes,
        hasOngoing: Boolean(ongoingSession),
        missingDays7d: trends['7d'].missingDaysCount,
        insufficientData7d: trends['7d'].insufficientData,
      },
    };
  }

  const api = {
    ENGINE_VERSION,
    analyzeSleep,
    mergeIntervals,
    time: { makeFormatter, zonedParts, addDays, localMidnightUtcMs },
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.SleepEngine = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
