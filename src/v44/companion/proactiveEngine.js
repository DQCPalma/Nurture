/* Nurture V6.1 — Proactive Intelligence & Adaptive Reminders Engine.
 * Local-first, offline-safe, timezone/DST-aware, quiet hours, snooze, ack, deduplication.
 * Covers: feeding intervals, sleep patterns, diaper completeness, growth checkup cadence,
 * appointments, vaccinations (DGS PNV), and milestones (CDC 2022).
 * Predictions are informational patterns only and NEVER medical facts or diagnoses.
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.NurtureProactive = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VACCINATION_REF = {
    source: 'DGS Portugal — Programa Nacional de Vacinação (PNV)',
    url: 'https://www.dgs.pt/paginas-de-sistema/saude-de-a-a-z/programa-nacional-de-vacinacao.aspx',
    jurisdiction: 'Portugal (DGS)',
    reviewDate: 'not verified',
    verificationStatus: 'not verified — requires pediatrician review',
    checkpointsMonths: [2, 4, 6, 12, 18],
  };

  const MILESTONE_REF = {
    source: 'CDC — Learn the Signs. Act Early. (2022 Revised Milestones)',
    url: 'https://www.cdc.gov/ncbddd/actearly/milestones/index.html',
    jurisdiction: 'US / International reference (CDC)',
    reviewDate: 'not verified',
    verificationStatus: 'not verified — requires pediatrician review',
    checkpointsMonths: [2, 4, 6, 9, 12, 15, 18, 24],
  };

  function isDiaperLike(r) {
    return (
      r.type === 'diaper' ||
      r.pee === 'yes' || r.pee === 'little' ||
      r.poo === 'yes' || r.poo === 'little' ||
      r.kind === 'wet' || r.kind === 'dirty' || r.kind === 'both' ||
      r.diaper === 'wet' || r.diaper === 'dirty' || r.diaper === 'both'
    );
  }

  function getHourInTimezone(date, timeZone) {
    if (!timeZone) return date.getHours();
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone }).formatToParts(date);
      const hPart = parts.find((p) => p.type === 'hour');
      return hPart ? Number(hPart.value) % 24 : date.getHours();
    } catch {
      return date.getHours();
    }
  }

  function isWithinQuietHours(date, quietStart = 22, quietEnd = 7, timeZone = null) {
    const h = getHourInTimezone(date, timeZone);
    if (quietStart > quietEnd) return h >= quietStart || h < quietEnd;
    return h >= quietStart && h < quietEnd;
  }

  function analyzeProactiveSignals({ baby, records = [], prefs = {}, acknowledgedKeys = [], snoozedUntil = {}, locale = 'en', now = new Date() } = {}) {
    const isPt = String(locale || 'en').toLowerCase().startsWith('pt');
    const isEs = String(locale || 'en').toLowerCase().startsWith('es');
    const defaultDisclaimer = isPt
      ? 'Padrão meramente informativo; não constitui conselho médico, horário clínico nem diagnóstico.'
      : isEs
        ? 'Patrón meramente informativo; no constituye consejo médico, horario clínico ni diagnóstico.'
        : 'Informational pattern only; not medical advice, schedule, or diagnosis.';
    const nowDate = now instanceof Date ? now : new Date(now);
    const nowMs = nowDate.getTime();
    const tz = prefs.timeZone || null;
    const quiet = prefs.quietHoursEnabled !== false && isWithinQuietHours(nowDate, prefs.quietStart ?? 22, prefs.quietEnd ?? 7, tz);
    const ackSet = new Set(acknowledgedKeys || []);
    const babyId = baby?.id || 'baby';
    const scoped = (records || []).filter((r) => !baby?.id || r.babyId === baby.id || r.baby === baby.id);
    const historical = scoped.filter((r) => {
      const ms = Date.parse(r.at);
      return Number.isFinite(ms) && ms <= nowMs;
    });

    const signals = [];
    const seenKeys = new Set();
    const pushSignal = (sig) => {
      if (seenKeys.has(sig.dedupKey) || ackSet.has(sig.dedupKey)) return;
      const snoozeExp = snoozedUntil[sig.dedupKey];
      if (snoozeExp && Date.parse(snoozeExp) > nowMs) return;
      seenKeys.add(sig.dedupKey);
      const suppressed = quiet && sig.priority !== 'high';
      const deliveryChannel = sig.clinicalVerificationRequired
        ? 'in_app_reference_only'
        : (!suppressed && (sig.priority === 'high' || sig.priority === 'medium') ? 'local_notification_candidate' : 'in_app_insight');
      signals.push({
        ...sig,
        isMedicalFact: false,
        deliveryChannel,
        disclaimer: defaultDisclaimer,
        suppressedByQuietHours: suppressed,
      });
    };

    // 1. Adaptive feeding interval pattern (historical only, never stale >24h, never a medical schedule)
    const feeds = historical.filter((r) => r.type === 'feed')
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    if (feeds.length >= 2 && (nowMs - Date.parse(feeds[0].at)) <= 24 * 3600000) {
      const intervals = [];
      for (let i = 0; i < Math.min(feeds.length - 1, 6); i++) {
        const diffMin = (Date.parse(feeds[i].at) - Date.parse(feeds[i + 1].at)) / 60000;
        if (diffMin >= 30 && diffMin <= 480) intervals.push(diffMin);
      }
      if (intervals.length) {
        const avgMin = Math.round(intervals.reduce((a, b) => a + b, 0) / intervals.length);
        const nextExpectedMs = Date.parse(feeds[0].at) + avgMin * 60000;
        if (nextExpectedMs <= nowMs + 30 * 60000 && nextExpectedMs >= nowMs - 6 * 3600000) {
          pushSignal({
            dedupKey: `feed-pattern:${babyId}:${feeds[0].at}`,
            kind: 'adaptive_feeding_window',
            priority: 'medium',
            title: isPt
              ? `Janela habitual de toma a aproximar-se (~${avgMin} min de intervalo médio; padrão informativo)`
              : isEs
                ? `Ventana habitual de toma acercándose (~${avgMin} min de intervalo medio; patrón informativo)`
                : `Typical feeding window approaching (~${avgMin} min average interval; informational pattern, not a medical schedule)`,
            scheduledAt: new Date(nextExpectedMs).toISOString(),
          });
        }
      }
    }

    // 2. Sleep pattern signal (24h historical sleep logged)
    const sleeps24 = historical.filter((r) => r.type === 'sleep' && Date.parse(r.at) >= nowMs - 24 * 3600000);
    if (sleeps24.length > 0) {
      const totalMin = sleeps24.reduce((s, x) => s + (Number(x.durationMin ?? x.minutes) || 0), 0);
      pushSignal({
        dedupKey: `sleep-pattern:${babyId}:${nowDate.toISOString().slice(0, 10)}`,
        kind: 'sleep_pattern',
        priority: 'low',
        title: isPt
          ? `Padrão de sono 24h: ${sleeps24.length} sessão(ões), total ${totalMin} min`
          : isEs
            ? `Patrón de sueño 24h: ${sleeps24.length} sesión(es), total ${totalMin} min`
            : `24h sleep pattern: ${sleeps24.length} session(s) totaling ${totalMin} min`,
        scheduledAt: nowDate.toISOString(),
      });
    }

    // 3. Diaper completeness check (last 24h historical, including combined feed+diaper events)
    const diapers24 = historical.filter((r) => isDiaperLike(r) && Date.parse(r.at) >= nowMs - 24 * 3600000);
    if (diapers24.length === 0 && historical.length > 0) {
      pushSignal({
        dedupKey: `diaper-gap:${babyId}:${nowDate.toISOString().slice(0, 10)}`,
        kind: 'diaper_completeness',
        priority: 'low',
        title: 'No diaper changes logged in the last 24 hours',
        scheduledAt: nowDate.toISOString(),
      });
    }

    // 4. Growth checkup cadence (> 30 days since last historical growth measurement)
    const growths = historical.filter((r) => r.type === 'growth' || r.collection === 'growth_measurements')
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    if (growths.length > 0) {
      const daysSince = Math.floor((nowMs - Date.parse(growths[0].at)) / 86400000);
      if (daysSince >= 30) {
        pushSignal({
          dedupKey: `growth-cadence:${babyId}:${growths[0].at}`,
          kind: 'growth_checkup_cadence',
          priority: 'low',
          title: `Last growth measurement was ${daysSince} days ago`,
          scheduledAt: nowDate.toISOString(),
        });
      }
    }

    // 5. Upcoming appointments within 48h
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

    // 6. Vaccination & 7. Milestone reference reminders based on exact calendar age (months)
    const birthRaw = baby?.birth || baby?.birthDate;
    if (birthRaw) {
      const bStr = String(birthRaw).slice(0, 10);
      const bmMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bStr);
      let ageMonths = null;
      if (bmMatch) {
        const by = Number(bmMatch[1]), bm = Number(bmMatch[2]) - 1, bd = Number(bmMatch[3]);
        const ny = nowDate.getUTCFullYear(), nm = nowDate.getUTCMonth(), nd = nowDate.getUTCDate();
        let mDiff = (ny - by) * 12 + (nm - bm);
        const dim = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
        if (nd < Math.min(bd, dim)) mDiff -= 1;
        ageMonths = Math.max(0, mDiff);
      }
      if (ageMonths !== null && VACCINATION_REF.checkpointsMonths.includes(ageMonths)) {
        pushSignal({
          dedupKey: `vaccination:${babyId}:${ageMonths}m`,
          kind: 'vaccination_schedule',
          priority: 'medium',
          title: `Reference vaccination checkpoint around ${ageMonths} months — confirm schedule with your clinic`,
          scheduledAt: nowDate.toISOString(),
          source: VACCINATION_REF.source,
          url: VACCINATION_REF.url,
          jurisdiction: VACCINATION_REF.jurisdiction,
          reviewDate: VACCINATION_REF.reviewDate,
          verificationStatus: VACCINATION_REF.verificationStatus,
          clinicalVerificationRequired: true,
        });
      }
      if (MILESTONE_REF.checkpointsMonths.includes(ageMonths)) {
        pushSignal({
          dedupKey: `milestone:${babyId}:${ageMonths}m`,
          kind: 'milestone_reminder',
          priority: 'low',
          title: `Developmental milestone reference window (${ageMonths} months) — review observations with pediatrician`,
          scheduledAt: nowDate.toISOString(),
          source: MILESTONE_REF.source,
          url: MILESTONE_REF.url,
          jurisdiction: MILESTONE_REF.jurisdiction,
          reviewDate: MILESTONE_REF.reviewDate,
          verificationStatus: MILESTONE_REF.verificationStatus,
          clinicalVerificationRequired: true,
        });
      }
    }

    return {
      generatedAt: nowDate.toISOString(),
      timeZone: tz,
      quietHoursActive: quiet,
      signals,
    };
  }

  return { VACCINATION_REF, MILESTONE_REF, isWithinQuietHours, analyzeProactiveSignals };
});
