/* Nurture V6.1 — Proactive Intelligence & Adaptive Reminders Engine.
 * Local-first, offline-safe, timezone-aware, quiet hours, snooze, ack, deduplication.
 * Predictions are informational patterns only and NEVER medical facts.
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.NurtureProactive = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function isWithinQuietHours(date, quietStart = 22, quietEnd = 7) {
    const h = date.getHours();
    if (quietStart > quietEnd) return h >= quietStart || h < quietEnd;
    return h >= quietStart && h < quietEnd;
  }

  function analyzeProactiveSignals({ baby, records = [], prefs = {}, acknowledgedKeys = [], snoozedUntil = {}, now = new Date() } = {}) {
    const nowDate = now instanceof Date ? now : new Date(now);
    const nowMs = nowDate.getTime();
    const quiet = prefs.quietHoursEnabled !== false && isWithinQuietHours(nowDate, prefs.quietStart ?? 22, prefs.quietEnd ?? 7);
    const ackSet = new Set(acknowledgedKeys || []);
    const babyId = baby?.id || 'baby';
    const scoped = (records || []).filter((r) => !baby?.id || r.babyId === baby.id || r.baby === baby.id);

    const signals = [];
    const pushSignal = (sig) => {
      if (ackSet.has(sig.dedupKey)) return;
      const snoozeExp = snoozedUntil[sig.dedupKey];
      if (snoozeExp && Date.parse(snoozeExp) > nowMs) return;
      signals.push({
        ...sig,
        isMedicalFact: false,
        disclaimer: 'Informational pattern only; not medical advice.',
        suppressedByQuietHours: quiet && sig.priority !== 'high',
      });
    };

    // 1. Adaptive feeding interval pattern
    const feeds = scoped.filter((r) => r.type === 'feed' && Number.isFinite(Date.parse(r.at)))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    if (feeds.length >= 2) {
      const intervals = [];
      for (let i = 0; i < Math.min(feeds.length - 1, 6); i++) {
        const diffMin = (Date.parse(feeds[i].at) - Date.parse(feeds[i + 1].at)) / 60000;
        if (diffMin >= 30 && diffMin <= 480) intervals.push(diffMin);
      }
      if (intervals.length) {
        const avgMin = Math.round(intervals.reduce((a, b) => a + b, 0) / intervals.length);
        const nextExpectedMs = Date.parse(feeds[0].at) + avgMin * 60000;
        if (nextExpectedMs <= nowMs + 30 * 60000) {
          pushSignal({
            dedupKey: `feed-pattern:${babyId}:${feeds[0].at}`,
            kind: 'adaptive_feeding_window',
            priority: 'medium',
            title: `Typical feeding window approaching (~${avgMin} min average interval)`,
            scheduledAt: new Date(nextExpectedMs).toISOString(),
          });
        }
      }
    }

    // 2. Diaper completeness check (last 24h)
    const diapers24 = scoped.filter((r) => r.type === 'diaper' && Date.parse(r.at) >= nowMs - 24 * 3600000);
    if (diapers24.length === 0 && scoped.length > 0) {
      pushSignal({
        dedupKey: `diaper-gap:${babyId}:${nowDate.toISOString().slice(0, 10)}`,
        kind: 'diaper_completeness',
        priority: 'low',
        title: 'No diaper changes logged in the last 24 hours',
        scheduledAt: nowDate.toISOString(),
      });
    }

    // 3. Upcoming appointments / vaccinations within 48h
    const appts = scoped.filter((r) => (r.type === 'appointment' || r.collection === 'appointments') && Date.parse(r.at) > nowMs && Date.parse(r.at) <= nowMs + 48 * 3600000);
    for (const a of appts) {
      pushSignal({
        dedupKey: `appt:${babyId}:${a.id || a.at}`,
        kind: 'appointment_reminder',
        priority: 'high',
        title: `Upcoming appointment: ${a.title || 'Scheduled visit'}`,
        scheduledAt: a.at,
      });
    }

    return {
      generatedAt: nowDate.toISOString(),
      quietHoursActive: quiet,
      signals,
    };
  }

  return { isWithinQuietHours, analyzeProactiveSignals };
});
