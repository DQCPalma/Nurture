/* Nurture V5.2 — Deterministic Local-First Diaper & Care Intelligence Engine
 *
 * Strictly descriptive diaper analytics:
 * - Wet, dirty, and mixed (both) diaper counts from both standalone diaper logs and feed-attached diapers.
 * - Rolling 24-hour and calendar-day summaries (timezone & DST accurate).
 * - 3/7/14/30-day trends excluding pre-birth days.
 * - Data-quality and missing/unknown-record indicators.
 * - Descriptive pairing with feeding counts (never diagnoses dehydration, constipation, or medical conditions).
 */
(function (root) {
  'use strict';

  const NutritionEngine =
    (typeof require === 'function' ? require('./nutritionEngine.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.NutritionEngine);

  const ENGINE_VERSION = '5.2.0';
  const TREND_WINDOWS = [3, 7, 14, 30];

  function round1(n) {
    return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
  }

  function makeFormatter(timeZone) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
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
      dayKey: `${String(m.year).padStart(4, '0')}-${String(m.month).padStart(2, '0')}-${String(m.day).padStart(2, '0')}`,
      localTime: `${String(hour).padStart(2, '0')}:${String(m.minute).padStart(2, '0')}`,
    };
  }

  function addDays(dayKey, delta) {
    const [y, mo, d] = dayKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, mo - 1, d + delta));
    return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }

  function normalizeDiaperState(rec) {
    const d = String(rec.diaper || '').toLowerCase().trim();
    if (d === 'wet' || d === 'dirty' || d === 'both') return d;
    // On a standalone diaper record "unknown" is a change of unknown content. On a feed it means "not recorded".
    if (d === 'unknown') return rec.type === 'diaper' ? 'unknown' : null;
    // Legacy pee/poo fields support
    const peePos = rec.pee === 'yes' || rec.pee === 'little';
    const pooPos = rec.poo === 'yes' || rec.poo === 'little';
    if (peePos && pooPos) return 'both';
    if (peePos) return 'wet';
    if (pooPos) return 'dirty';
    if (rec.type === 'diaper') return 'unknown';
    return null;
  }

  function summarizeList(items, feedCountInWindow) {
    let wetOnly = 0;
    let dirtyOnly = 0;
    let mixedBoth = 0;
    let unknownCount = 0;
    for (const it of items) {
      if (it.state === 'wet') wetOnly += 1;
      else if (it.state === 'dirty') dirtyOnly += 1;
      else if (it.state === 'both') mixedBoth += 1;
      else unknownCount += 1;
    }
    const knownCount = wetOnly + dirtyOnly + mixedBoth;
    const totalWet = wetOnly + mixedBoth;
    const totalDirty = dirtyOnly + mixedBoth;
    return {
      totalChanges: items.length,
      knownCount,
      unknownCount,
      wetOnly,
      dirtyOnly,
      mixedBoth,
      totalWet,
      totalDirty,
      feedsInWindow: feedCountInWindow,
      recordIds: items.map((i) => i.id),
    };
  }

  function analyzeDiapers(input) {
    const cfg = input || {};
    const baby = cfg.baby || null;
    const nowMs = cfg.now !== undefined && cfg.now !== null ? new Date(cfg.now).getTime() : Date.now();
    const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
    const timezone = NutritionEngine ? NutritionEngine.resolveTimezone(cfg.timezone) : 'UTC';
    const fmt = makeFormatter(timezone);

    const allRecords = Array.isArray(cfg.records) ? cfg.records : [];
    const babyRecords = baby && baby.id
      ? allRecords.filter((r) => (r.babyId ?? r.baby) === baby.id)
      : [];

    const birthMs = baby && baby.birth ? Date.parse(baby.birth) : NaN;
    const birthDayKey = Number.isFinite(birthMs) && birthMs <= safeNowMs ? zonedParts(birthMs, fmt).dayKey : null;
    const todayKey = zonedParts(safeNowMs, fmt).dayKey;

    const events = [];
    const feeds = [];
    for (const r of babyRecords) {
      if (!r.at) continue;
      const ms = Date.parse(r.at);
      if (!Number.isFinite(ms) || ms > safeNowMs) continue;
      const p = zonedParts(ms, fmt);
      if (r.type === 'feed') feeds.push({ id: r.id, ms, dayKey: p.dayKey });
      if (r.type === 'diaper' || r.type === 'feed') {
        const state = normalizeDiaperState(r);
        if (state) {
          events.push({
            id: r.id || `dp-${ms}`,
            ms,
            at: new Date(ms).toISOString(),
            dayKey: p.dayKey,
            localTime: p.localTime,
            state,
            sourceType: r.type,
            note: r.note || '',
          });
        }
      }
    }
    events.sort((a, b) => a.ms - b.ms);

    const rollingStart = safeNowMs - 24 * 3600000;
    const rollingEvents = events.filter((e) => e.ms > rollingStart && e.ms <= safeNowMs);
    const rollingFeeds = feeds.filter((f) => f.ms > rollingStart && f.ms <= safeNowMs).length;
    const todayEvents = events.filter((e) => e.dayKey === todayKey);
    const todayFeeds = feeds.filter((f) => f.dayKey === todayKey).length;

    const rolling24h = {
      category: 'observed_measurement',
      ...summarizeList(rollingEvents, rollingFeeds),
    };
    const calendarToday = {
      category: 'observed_measurement',
      dayKey: todayKey,
      ...summarizeList(todayEvents, todayFeeds),
    };

    const byDay = new Map();
    const feedsByDay = new Map();
    for (const e of events) {
      if (!byDay.has(e.dayKey)) byDay.set(e.dayKey, []);
      byDay.get(e.dayKey).push(e);
    }
    for (const f of feeds) {
      feedsByDay.set(f.dayKey, (feedsByDay.get(f.dayKey) || 0) + 1);
    }

    const dailySeries30 = [];
    for (let offset = 29; offset >= 0; offset--) {
      const dk = addDays(todayKey, -offset);
      const isPreBirth = Boolean(birthDayKey && dk < birthDayKey);
      const list = isPreBirth ? [] : (byDay.get(dk) || []);
      const fCount = isPreBirth ? 0 : (feedsByDay.get(dk) || 0);
      const sum = summarizeList(list, fCount);
      let status = 'observed';
      if (isPreBirth) status = 'pre_birth';
      else if (list.length === 0) status = 'missing';
      else if (dk === todayKey) status = 'partial_today';

      dailySeries30.push({ dayKey: dk, isPreBirth, status, ...sum });
    }

    const trends = {};
    for (const days of TREND_WINDOWS) {
      const slice = dailySeries30.slice(dailySeries30.length - days);
      const eligible = slice.filter((d) => !d.isPreBirth);
      const withData = eligible.filter((d) => d.totalChanges > 0);
      const observedFull = eligible.filter((d) => d.status === 'observed');
      const missingDays = eligible.filter((d) => d.status === 'missing');
      const basis = observedFull.length > 0 ? observedFull : withData;

      const avgDailyWet = basis.length ? round1(basis.reduce((s, d) => s + d.totalWet, 0) / basis.length) : null;
      const avgDailyDirty = basis.length ? round1(basis.reduce((s, d) => s + d.totalDirty, 0) / basis.length) : null;
      const avgDailyChanges = basis.length ? round1(basis.reduce((s, d) => s + d.totalChanges, 0) / basis.length) : null;
      const avgDailyFeeds = basis.length ? round1(basis.reduce((s, d) => s + d.feedsInWindow, 0) / basis.length) : null;

      let deltaWetPct = null;
      if (basis.length >= 4) {
        const mid = Math.floor(basis.length / 2);
        const prior = basis.slice(0, mid).reduce((s, d) => s + d.totalWet, 0) / mid;
        const recent = basis.slice(mid).reduce((s, d) => s + d.totalWet, 0) / (basis.length - mid);
        if (prior > 0) deltaWetPct = round1(((recent - prior) / prior) * 100);
      }

      trends[`${days}d`] = {
        category: 'statistical_trend',
        days,
        eligibleDaysCount: eligible.length,
        preBirthDaysCount: slice.length - eligible.length,
        daysWithDataCount: withData.length,
        missingDaysCount: missingDays.length,
        insufficientData: withData.length < Math.min(2, Math.max(1, eligible.length)),
        avgDailyWet,
        avgDailyDirty,
        avgDailyChanges,
        avgDailyFeeds,
        deltaWetPct,
        unknownCount: eligible.reduce((s, d) => s + d.unknownCount, 0),
        dailySeries: slice,
        recordIds: withData.flatMap((d) => d.recordIds),
      };
    }

    return {
      engineVersion: ENGINE_VERSION,
      generatedAt: new Date(safeNowMs).toISOString(),
      timezone,
      babyId: baby ? baby.id : null,
      rolling24h,
      calendarToday,
      trends,
      timeline: events.slice().reverse().slice(0, 40),
      dataQuality: {
        missingDays7d: trends['7d'].missingDaysCount,
        unknownRecords7d: trends['7d'].unknownCount,
        insufficientData7d: trends['7d'].insufficientData,
      },
    };
  }

  const api = {
    ENGINE_VERSION,
    analyzeDiapers,
    normalizeDiaperState,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.DiaperEngine = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
