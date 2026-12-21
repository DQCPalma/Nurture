/* Nurture V6.0 — Local-First Hybrid AI Baby Companion Engine.
 * Strictly separates: facts, calculated trends, observations, and explanations.
 * Local deterministic rules + versioned clinical knowledge base (WHO/DGS/NHS/CDC).
 * Zero paid inference, zero external AI transmission, zero diagnoses or medication dosing.
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.NurtureAICompanion = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ENGINE_META = {
    engine: 'Nurture Local-First Companion',
    version: '6.0.0',
    provider: 'local-deterministic-rules',
    externalAiUsed: false,
    honestLabel: 'Rules-based local companion (no external AI)',
  };

  const KNOWLEDGE_BASE = [
    {
      id: 'who-feeding-0-6m',
      topic: 'feeding',
      source: 'WHO Infant and Young Child Feeding Guidelines',
      url: 'https://www.who.int/health-topics/infant-nutrition',
      jurisdiction: 'Global (WHO)',
      ageRangeMonths: [0, 6],
      reviewDate: 'not verified',
      verificationStatus: 'not verified — requires pediatrician review',
      guidance: 'Responsive feeding based on hunger and satiety cues; breastmilk or infant formula provides complete nutrition in the first 6 months.',
      escalation: 'Contact your pediatrician or SNS 24 (808 24 24 24 in Portugal) if intake drops sharply, wet diapers decrease, or the baby appears lethargic.',
    },
    {
      id: 'dgs-pt-growth-monitoring',
      topic: 'growth',
      source: 'DGS Portugal — Programa Nacional de Saúde Infantil e Juvenil (PNSIJ)',
      url: 'https://www.dgs.pt/paginas-de-sistema/saude-de-a-a-z/programa-nacional-de-saude-infantil-e-juvenil.aspx',
      jurisdiction: 'Portugal (DGS)',
      ageRangeMonths: [0, 60],
      reviewDate: 'not verified',
      verificationStatus: 'not verified — requires pediatrician review',
      guidance: 'Weight, length, and head circumference trends are interpreted longitudinally on WHO 2006 growth curves during scheduled well-child visits.',
      escalation: 'Discuss any sustained percentile crossing or weight faltering with your pediatrician.',
    },
    {
      id: 'nhs-safe-sleep',
      topic: 'sleep',
      source: 'NHS — Safe Sleep for Babies',
      url: 'https://www.nhs.uk/conditions/baby/caring-for-a-newborn/reduce-the-risk-of-sudden-infant-death-syndrome/',
      jurisdiction: 'UK (NHS)',
      ageRangeMonths: [0, 12],
      reviewDate: 'not verified',
      verificationStatus: 'not verified — requires pediatrician review',
      guidance: 'Place baby on their back to sleep on a firm, flat, clear mattress in the same room as a caregiver for the first 6 months.',
      escalation: 'Seek urgent medical care for breathing difficulties, unusual unresponsiveness, or persistent high fever.',
    },
    {
      id: 'cdc-milestones-track',
      topic: 'milestones',
      source: 'CDC — Learn the Signs. Act Early. (2022 Revised Milestones)',
      url: 'https://www.cdc.gov/ncbddd/actearly/milestones/index.html',
      jurisdiction: 'US / International reference (CDC)',
      ageRangeMonths: [2, 60],
      reviewDate: 'not verified',
      verificationStatus: 'not verified — requires pediatrician review',
      guidance: 'Developmental milestones represent skills most children (75%+) reach by a given age and help guide conversations with clinicians.',
      escalation: 'Share any developmental concerns or loss of previously acquired skills with your pediatrician early.',
    },
  ];

  const BLOCKED_CLINICAL_RE = /\b(diagn[oó]s|dose|dosag|dosis|mg\/kg|antibi[oó]t|paracetamol|ibuprofen|prescri|medicament|receit|receta|treat|tratar|curar|doen[cç]a|enfermedad)/i;

  function normLocale(loc) {
    const s = String(loc || 'en').toLowerCase();
    if (s.startsWith('pt')) return 'pt-PT';
    if (s.startsWith('es')) return 'es-ES';
    return 'en';
  }

  function dayKeyInTz(ms, tz = 'Europe/Lisbon') {
    try {
      const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
      return fmt.format(new Date(ms));
    } catch {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }

  function isDiaperLike(r) {
    return (
      r.type === 'diaper' ||
      r.pee === 'yes' || r.pee === 'little' || r.pee === 'unknown' ||
      r.poo === 'yes' || r.poo === 'little' || r.poo === 'unknown' ||
      r.kind === 'wet' || r.kind === 'dirty' || r.kind === 'both' ||
      r.diaper === 'wet' || r.diaper === 'dirty' || r.diaper === 'both' || r.diaper === 'unknown'
    );
  }

  function isWet(r) {
    return r.pee === 'yes' || r.pee === 'little' || r.kind === 'wet' || r.kind === 'both' || r.diaper === 'wet' || r.diaper === 'both';
  }

  function isDirty(r) {
    return r.poo === 'yes' || r.poo === 'little' || r.kind === 'dirty' || r.kind === 'both' || r.diaper === 'dirty' || r.diaper === 'both';
  }

  function isUnknownDiaper(r) {
    return r.pee === 'unknown' || r.poo === 'unknown' || r.diaper === 'unknown';
  }

  function hasMeasuredMl(r) {
    return r.ml !== null && r.ml !== undefined && r.ml !== '' && Number.isFinite(Number(r.ml));
  }

  function parsePeriodFromQuestion(q, nowMs, tz) {
    const lower = q.toLowerCase();
    const isoMatch = q.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      return { kind: 'specific_date', dateKey: isoMatch[1], label: isoMatch[1] };
    }
    const dmyMatch = q.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
    if (dmyMatch) {
      const key = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
      return { kind: 'specific_date', dateKey: key, label: key };
    }
    const customDays = lower.match(/(?:last|past|últim[oa]s?|ultim[oa]s?)\s+(\d{1,2})\s*(?:days?|dias?|días?)/i);
    if (customDays) {
      const days = Math.max(1, Math.min(90, parseInt(customDays[1], 10)));
      return { kind: days === 7 ? '7day' : 'custom_days', days, fromMs: nowMs - days * 86400000, toMs: nowMs, label: `${days}d` };
    }
    if (/\b(yesterday|ontem|ayer)\b/i.test(lower)) {
      const yKey = dayKeyInTz(nowMs - 86400000, tz);
      return { kind: 'yesterday', dateKey: yKey, label: yKey };
    }
    if (/\b(today|hoje|hoy)\b/i.test(lower) && !/24\s*h/i.test(lower)) {
      const tKey = dayKeyInTz(nowMs, tz);
      return { kind: 'today', dateKey: tKey, label: tKey };
    }
    if (/\b(7\s*days?|7\s*dias?|7\s*días?|week|semana)\b/i.test(lower)) {
      return { kind: '7day', days: 7, fromMs: nowMs - 7 * 86400000, toMs: nowMs, label: '7d' };
    }
    return { kind: 'rolling24h', fromMs: nowMs - 24 * 3600000, toMs: nowMs, label: '24h' };
  }

  function filterByPeriod(records, period, nowMs, tz) {
    return records.filter((r) => {
      const ms = toMs(r.at);
      if (ms === null || ms > nowMs) return false;
      if (period.kind === 'today' || period.kind === 'yesterday' || period.kind === 'specific_date') {
        return dayKeyInTz(ms, tz) === period.dateKey;
      }
      return ms >= period.fromMs && ms <= period.toMs;
    });
  }

  function toMs(iso) {
    const t = Date.parse(iso);
    return Number.isFinite(t) ? t : null;
  }

  function buildBabyContext({ baby, records = [], currentCaregiverId = null, now = new Date(), timezone = 'Europe/Lisbon' } = {}) {
    const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
    const h24 = nowMs - 24 * 3600000;
    const d7 = nowMs - 7 * 24 * 3600000;
    const babyId = baby?.id || null;
    const allScoped = (records || []).filter((r) => !babyId || r.babyId === babyId || r.baby === babyId);
    const futureRecords = allScoped.filter((r) => { const ms = toMs(r.at); return ms !== null && ms > nowMs; });
    const scoped = allScoped.filter((r) => { const ms = toMs(r.at); return ms !== null && ms <= nowMs; });

    const feeds24 = [], feeds7d = [], sleeps24 = [], diapers24 = [], growths = [], appointments = [], observations = [];
    for (const r of scoped) {
      const ms = toMs(r.at);
      if (ms === null) continue;
      if (r.type === 'feed') {
        if (ms >= h24 && ms <= nowMs) feeds24.push(r);
        if (ms >= d7 && ms <= nowMs) feeds7d.push(r);
      }
      if (r.type === 'sleep') {
        if (ms >= h24 && ms <= nowMs) sleeps24.push(r);
      }
      if (isDiaperLike(r)) {
        if (ms >= h24 && ms <= nowMs) diapers24.push(r);
      }
      if (r.type === 'growth' || r.collection === 'growth_measurements') {
        growths.push(r);
      } else if (r.type === 'appointment' || r.collection === 'appointments') {
        appointments.push(r);
      } else if (r.type === 'observation' || r.collection === 'observations') {
        observations.push(r);
      }
    }
    // Upcoming appointments may be future-dated
    for (const r of futureRecords) {
      if (r.type === 'appointment' || r.collection === 'appointments') appointments.push(r);
    }

    const measuredFeeds24 = feeds24.filter(hasMeasuredMl);
    const totalMl24 = measuredFeeds24.reduce((s, f) => s + Number(f.ml), 0);
    const totalSleepMin24 = sleeps24.reduce((s, x) => s + (Number(x.durationMin ?? x.minutes) || 0), 0);
    const wet24 = diapers24.filter(isWet).length;
    const dirty24 = diapers24.filter(isDirty).length;

    growths.sort((a, b) => (toMs(b.at) || 0) - (toMs(a.at) || 0));
    const latestGrowth = growths[0] || null;
    const upcomingAppointments = appointments
      .filter((a) => (toMs(a.at) || 0) >= nowMs)
      .sort((a, b) => (toMs(a.at) || 0) - (toMs(b.at) || 0));

    const birthMs = baby?.birth ? toMs(baby.birth) : (baby?.birthDate ? toMs(baby.birthDate) : null);
    const ageDays = birthMs !== null ? Math.max(0, Math.floor((nowMs - birthMs) / 86400000)) : null;

    // Caregiver handover delta: records since the last entry by another caregiver (fallback to 24h)
    const authorOf = (r) => r.createdBy || r.updatedBy || r.authorId || null;
    const otherEntries = currentCaregiverId
      ? scoped.filter((r) => { const a = authorOf(r); return a && a !== currentCaregiverId && toMs(r.at) !== null; })
          .sort((a, b) => (toMs(b.at) || 0) - (toMs(a.at) || 0))
      : [];
    let handoverDelta;
    if (otherEntries.length > 0) {
      const sinceMs = toMs(otherEntries[0].at);
      const sinceRecs = scoped.filter((r) => { const ms = toMs(r.at); return ms !== null && ms > sinceMs && ms <= nowMs; });
      const sFeeds = sinceRecs.filter((r) => r.type === 'feed');
      const sMl = sFeeds.filter((f) => Number.isFinite(Number(f.ml))).reduce((s, f) => s + Number(f.ml), 0);
      const sSleep = sinceRecs.filter((r) => r.type === 'sleep').reduce((s, x) => s + (Number(x.durationMin ?? x.minutes) || 0), 0);
      const sDiapers = sinceRecs.filter((r) => r.type === 'diaper').length;
      const sObs = sinceRecs.filter((r) => r.type === 'observation' || r.collection === 'observations').map((o) => ({ at: o.at, note: o.note || '' }));
      handoverDelta = {
        fallbackTo24h: false,
        sinceAt: otherEntries[0].at,
        otherCaregiverId: authorOf(otherEntries[0]),
        feeds: sFeeds.length,
        ml: sMl,
        sleepMin: sSleep,
        diapers: sDiapers,
        observations: sObs,
      };
    } else {
      handoverDelta = {
        fallbackTo24h: true,
        sinceAt: new Date(h24).toISOString(),
        otherCaregiverId: null,
        feeds: feeds24.length,
        ml: totalMl24,
        sleepMin: totalSleepMin24,
        diapers: diapers24.length,
        observations: observations.slice(0, 5).map((o) => ({ at: o.at, note: o.note || '' })),
      };
    }

    return {
      meta: { ...ENGINE_META, generatedAt: new Date(nowMs).toISOString(), timezone },
      baby: { id: babyId, name: baby?.name || 'Baby', ageDays },
      handoverDelta,
      scopedRecords: scoped,
      futureRecordsExcluded: futureRecords.filter((r) => r.type !== 'appointment' && r.collection !== 'appointments').length,
      facts: {
        feeds24Count: feeds24.length,
        measuredFeeds24Count: measuredFeeds24.length,
        totalMl24,
        sleep24Count: sleeps24.length,
        totalSleepMin24,
        diaper24Count: diapers24.length,
        wetDiapers24: wet24,
        dirtyDiapers24: dirty24,
        latestGrowth: latestGrowth ? { at: latestGrowth.at, weight_g: latestGrowth.weight_g ?? latestGrowth.weight ?? null, length_cm: latestGrowth.length_cm ?? latestGrowth.length ?? null } : null,
        upcomingAppointments: upcomingAppointments.slice(0, 5).map((a) => ({ at: a.at, title: a.title || '' })),
      },
      trends: {
        feeds7dCount: feeds7d.length,
        avgFeedsPerDay7d: Number((feeds7d.length / 7).toFixed(1)),
      },
      observations: observations.slice(0, 10).map((o) => ({ at: o.at, note: o.note || '' })),
      explanations: [
        `24h window: ${new Date(h24).toISOString()} to ${new Date(nowMs).toISOString()}`,
        `Calculated strictly from ${scoped.length} authorized local records.`,
      ],
    };
  }

  function answerQuestion({ question, context, locale = 'en', now } = {}) {
    const loc = normLocale(locale);
    const q = String(question || '').trim();
    const tz = context?.meta?.timezone || 'Europe/Lisbon';
    const nowMs = now ? (now instanceof Date ? now.getTime() : Date.parse(now)) : (toMs(context?.meta?.generatedAt) || Date.now());
    const scoped = context?.scopedRecords || [];
    const babyId = context?.baby?.id || null;
    const babyName = context?.baby?.name || 'Baby';

    const MSG = {
      'pt-PT': {
        empty: 'Faz uma pergunta sobre alimentação, sono, fraldas, crescimento ou consultas.',
        safety: 'A Nurture não diagnostica doenças, não prescreve tratamentos nem calcula doses de medicamentos. Consulta o pediatra ou liga para o SNS 24 (808 24 24 24) / emergência médica.',
        unsupported: 'Esta pergunta está fora do âmbito suportado pela Nurture (alimentação, sono, fraldas, crescimento e consultas). Não foi gerado nenhum resumo genérico.',
        noFeed: (p) => `Sem registos de alimentação suficientes no período (${p}) para ${babyName}.`,
        noLastFeed: `Ainda não existem tomas registadas para ${babyName}.`,
        lastFeed: (at, mins, mlText) => `Última toma de ${babyName}: ${at} (há ${mins} min)${mlText}.`,
        feedAns: (p, cnt, meas, ml, unmeas, fut) => `Período ${p} (${babyName}): ${cnt} toma(s), ${meas} com volume medido (${ml} ml total)${unmeas ? `, ${unmeas} sem volume medido` : ''}.${fut ? ` (${fut} registo(s) futuro(s) excluído(s).)` : ''}`,
        noDiaper: (p) => `Sem registos de fralda no período (${p}) para ${babyName}.`,
        diaperAns: (p, cnt, wet, dirty, unk) => `Período ${p} (${babyName}): ${cnt} registo(s) de fralda (${wet} xixi, ${dirty} cocó${unk ? `, ${unk} desconhecido` : ''}).`,
        noSleep: (p) => `Sem registos de sono no período (${p}) para ${babyName}.`,
        sleepAns: (p, cnt, mins) => `Período ${p} (${babyName}): ${cnt} sessão(ões) de sono, total ${mins} min.`,
        noGrowth: `Ainda não existem medições de crescimento registadas para ${babyName}.`,
        growthAns: (at, w, l) => `Última medição de crescimento (${at}) para ${babyName}: peso ${w} g, comprimento ${l} cm.`,
        noAppt: `Sem consultas futuras agendadas para ${babyName}.`,
        apptAns: (cnt, first) => `${cnt} consulta(s) futura(s) para ${babyName}. Próxima: ${first.title || 'Consulta'} (${first.at}).`,
      },
      'es-ES': {
        empty: 'Haz una pregunta sobre alimentación, sueño, pañales, crecimiento o citas.',
        safety: 'Nurture no diagnostica enfermedades, no prescribe tratamientos ni calcula dosis de medicamentos. Consulta con tu pediatra o servicios de urgencias.',
        unsupported: 'Esta pregunta está fuera del alcance soportado por Nurture (alimentación, sueño, pañales, crecimiento y citas). No se generó ningún resumen genérico.',
        noFeed: (p) => `Sin registros de alimentación suficientes en el período (${p}) para ${babyName}.`,
        noLastFeed: `Aún no hay tomas registradas para ${babyName}.`,
        lastFeed: (at, mins, mlText) => `Última toma de ${babyName}: ${at} (hace ${mins} min)${mlText}.`,
        feedAns: (p, cnt, meas, ml, unmeas, fut) => `Período ${p} (${babyName}): ${cnt} toma(s), ${meas} con volumen medido (${ml} ml total)${unmeas ? `, ${unmeas} sin volumen medido` : ''}.${fut ? ` (${fut} registro(s) futuro(s) excluido(s).)` : ''}`,
        noDiaper: (p) => `Sin registros de pañal en el período (${p}) para ${babyName}.`,
        diaperAns: (p, cnt, wet, dirty, unk) => `Período ${p} (${babyName}): ${cnt} registro(s) de pañal (${wet} pipí, ${dirty} caca${unk ? `, ${unk} desconocido` : ''}).`,
        noSleep: (p) => `Sin registros de sueño en el período (${p}) para ${babyName}.`,
        sleepAns: (p, cnt, mins) => `Período ${p} (${babyName}): ${cnt} sesión(es) de sueño, total ${mins} min.`,
        noGrowth: `Aún no hay mediciones de crecimiento registradas para ${babyName}.`,
        growthAns: (at, w, l) => `Última medición de crecimiento (${at}) para ${babyName}: peso ${w} g, longitud ${l} cm.`,
        noAppt: `Sin citas futuras programadas para ${babyName}.`,
        apptAns: (cnt, first) => `${cnt} cita(s) futura(s) para ${babyName}. Próxima: ${first.title || 'Cita'} (${first.at}).`,
      },
      en: {
        empty: 'Ask a question about feeding, sleep, diapers, growth, or appointments.',
        safety: 'Nurture cannot diagnose medical conditions, prescribe treatments, or calculate medication doses. Please consult your pediatrician or local emergency services.',
        unsupported: 'This question is outside Nurture supported intents (feeding, sleep, diapers, growth, and appointments). No generic summary was returned.',
        noFeed: (p) => `Insufficient feeding data in period (${p}) for ${babyName}.`,
        noLastFeed: `No feeds recorded yet for ${babyName}.`,
        lastFeed: (at, mins, mlText) => `Last feed for ${babyName}: ${at} (${mins} min ago)${mlText}.`,
        feedAns: (p, cnt, meas, ml, unmeas, fut) => `Period ${p} (${babyName}): ${cnt} feed(s), ${meas} measured (${ml} ml total)${unmeas ? `, ${unmeas} unmeasured` : ''}.${fut ? ` (${fut} future-dated record(s) excluded.)` : ''}`,
        noDiaper: (p) => `No diaper records in period (${p}) for ${babyName}.`,
        diaperAns: (p, cnt, wet, dirty, unk) => `Period ${p} (${babyName}): ${cnt} diaper record(s) (${wet} wet, ${dirty} dirty${unk ? `, ${unk} unknown` : ''}).`,
        noSleep: (p) => `No sleep records in period (${p}) for ${babyName}.`,
        sleepAns: (p, cnt, mins) => `Period ${p} (${babyName}): ${cnt} sleep session(s), ${mins} min total.`,
        noGrowth: `No growth measurements recorded yet for ${babyName}.`,
        growthAns: (at, w, l) => `Latest growth measurement (${at}) for ${babyName}: weight ${w} g, length ${l} cm.`,
        noAppt: `No upcoming appointments scheduled for ${babyName}.`,
        apptAns: (cnt, first) => `${cnt} upcoming appointment(s) for ${babyName}. Next: ${first.title || 'Appointment'} (${first.at}).`,
      },
    }[loc];

    if (!q) {
      return { status: 'empty', intent: 'empty', locale: loc, babyId, answer: MSG.empty, sources: [], recordRefs: [], meta: ENGINE_META };
    }
    if (BLOCKED_CLINICAL_RE.test(q)) {
      return {
        status: 'safety_boundary',
        intent: 'clinical_blocked',
        locale: loc,
        babyId,
        safetyBoundary: true,
        answer: MSG.safety,
        sources: KNOWLEDGE_BASE.map((k) => ({ id: k.id, source: k.source, reviewDate: k.reviewDate })),
        recordRefs: [],
        meta: ENGINE_META,
      };
    }

    const lower = q.toLowerCase();
    const period = parsePeriodFromQuestion(q, nowMs, tz);
    const inPeriod = filterByPeriod(scoped, period, nowMs, tz);
    const refsOf = (arr) => arr.slice(0, 20).map((r) => ({ id: r.id || null, at: r.at, type: r.type || r.collection || 'record' }));

    // 1. Last feeding intent (never hijack "last N days" / "last 24h" range queries)
    const isRangePhrase = /(last|past|últim[oa]s?|ultim[oa]s?)\s+(\d+|24\s*h|week|semana)/i.test(lower);
    if (!isRangePhrase && (/(last|últim[oa]|ultim[oa]|when|quando|cu[aá]ndo).*(feed|milk|leite|leche|toma|biber|mam)/i.test(lower) || /(feed|toma|biber).*(last|últim[oa]|ultim[oa])/i.test(lower))) {
      const allFeeds = scoped.filter((r) => r.type === 'feed').sort((a, b) => (toMs(b.at) || 0) - (toMs(a.at) || 0));
      if (!allFeeds.length) {
        return { status: 'insufficient_data', intent: 'last_feeding', period: { kind: 'latest' }, locale: loc, babyId, answer: MSG.noLastFeed, sources: [KNOWLEDGE_BASE[0]], recordRefs: [], meta: ENGINE_META };
      }
      const last = allFeeds[0];
      const mins = Math.max(0, Math.round((nowMs - (toMs(last.at) || nowMs)) / 60000));
      const mlText = hasMeasuredMl(last) ? ` · ${Number(last.ml)} ml` : '';
      return {
        status: 'grounded',
        intent: 'last_feeding',
        period: { kind: 'latest' },
        locale: loc,
        babyId,
        answer: MSG.lastFeed(last.at, mins, mlText),
        calculation: { lastAt: last.at, elapsedMin: mins, measuredMl: hasMeasuredMl(last) ? Number(last.ml) : null },
        recordRefs: refsOf([last]),
        sources: [{ id: 'records-last-feed', source: 'Authorized local feeding records', date: last.at }, KNOWLEDGE_BASE[0]],
        meta: ENGINE_META,
      };
    }

    // 2. Feeding intent
    if (/feed|milk|leite|leche|ml|aliment|toma|biber|mam/i.test(lower)) {
      const feeds = inPeriod.filter((r) => r.type === 'feed');
      if (!feeds.length) {
        return { status: 'insufficient_data', intent: 'feeding', period, locale: loc, babyId, answer: MSG.noFeed(period.label), sources: [KNOWLEDGE_BASE[0]], recordRefs: [], meta: ENGINE_META };
      }
      const measured = feeds.filter(hasMeasuredMl);
      const totalMl = measured.reduce((s, r) => s + Number(r.ml), 0);
      const unmeasured = feeds.length - measured.length;
      return {
        status: 'grounded',
        intent: 'feeding',
        period,
        locale: loc,
        babyId,
        answer: MSG.feedAns(period.label, feeds.length, measured.length, totalMl, unmeasured, context?.futureRecordsExcluded || 0),
        calculation: { count: feeds.length, measuredCount: measured.length, unmeasuredCount: unmeasured, totalMl, futureRecordsExcluded: context?.futureRecordsExcluded || 0 },
        recordRefs: refsOf(feeds),
        sources: [{ id: `records-feed-${period.kind}`, source: 'Authorized local feeding records', date: context?.meta?.generatedAt }, KNOWLEDGE_BASE[0]],
        meta: ENGINE_META,
      };
    }

    // 3. Diaper intent (includes combined feed+diaper records)
    if (/diaper|fralda|pa[nñ]al|wet|dirty|xixi|coc[oó]|pip[ií]|caca/i.test(lower)) {
      const diapers = inPeriod.filter(isDiaperLike);
      if (!diapers.length) {
        return { status: 'insufficient_data', intent: 'diaper', period, locale: loc, babyId, answer: MSG.noDiaper(period.label), sources: [], recordRefs: [], meta: ENGINE_META };
      }
      const wet = diapers.filter(isWet).length;
      const dirty = diapers.filter(isDirty).length;
      const unk = diapers.filter(isUnknownDiaper).length;
      return {
        status: 'grounded',
        intent: 'diaper',
        period,
        locale: loc,
        babyId,
        answer: MSG.diaperAns(period.label, diapers.length, wet, dirty, unk),
        calculation: { count: diapers.length, wet, dirty, unknown: unk },
        recordRefs: refsOf(diapers),
        sources: [{ id: `records-diaper-${period.kind}`, source: 'Authorized local diaper records', date: context?.meta?.generatedAt }],
        meta: ENGINE_META,
      };
    }

    // 4. Sleep intent
    if (/sleep|sono|sue[nñ]o|sesta|siesta|dorm/i.test(lower)) {
      const sleeps = inPeriod.filter((r) => r.type === 'sleep');
      if (!sleeps.length) {
        return { status: 'insufficient_data', intent: 'sleep', period, locale: loc, babyId, answer: MSG.noSleep(period.label), sources: [KNOWLEDGE_BASE[2]], recordRefs: [], meta: ENGINE_META };
      }
      const totalMin = sleeps.reduce((s, r) => s + (Number(r.durationMin ?? r.minutes) || 0), 0);
      return {
        status: 'grounded',
        intent: 'sleep',
        period,
        locale: loc,
        babyId,
        answer: MSG.sleepAns(period.label, sleeps.length, totalMin),
        calculation: { count: sleeps.length, totalMin },
        recordRefs: refsOf(sleeps),
        sources: [{ id: `records-sleep-${period.kind}`, source: 'Authorized local sleep records', date: context?.meta?.generatedAt }, KNOWLEDGE_BASE[2]],
        meta: ENGINE_META,
      };
    }

    // 5. Growth intent
    if (/weight|peso|growth|cresc|crec|altura|compr|longit|percentil/i.test(lower)) {
      const f = context?.facts || {};
      if (!f.latestGrowth) {
        return { status: 'insufficient_data', intent: 'growth', period: { kind: 'latest' }, locale: loc, babyId, answer: MSG.noGrowth, sources: [KNOWLEDGE_BASE[1]], recordRefs: [], meta: ENGINE_META };
      }
      return {
        status: 'grounded',
        intent: 'growth',
        period: { kind: 'latest' },
        locale: loc,
        babyId,
        answer: MSG.growthAns(f.latestGrowth.at, f.latestGrowth.weight_g ?? '—', f.latestGrowth.length_cm ?? '—'),
        calculation: f.latestGrowth,
        recordRefs: [{ id: null, at: f.latestGrowth.at, type: 'growth' }],
        sources: [{ id: 'growth-latest', source: 'Authorized local growth measurements', date: f.latestGrowth.at }, KNOWLEDGE_BASE[1]],
        meta: ENGINE_META,
      };
    }

    // 6. Appointments intent
    if (/appoint|consult|cita|pediatr|vacin|vacun/i.test(lower)) {
      const upcoming = context?.facts?.upcomingAppointments || [];
      if (!upcoming.length) {
        return { status: 'insufficient_data', intent: 'appointments', period: { kind: 'upcoming' }, locale: loc, babyId, answer: MSG.noAppt, sources: [], recordRefs: [], meta: ENGINE_META };
      }
      return {
        status: 'grounded',
        intent: 'appointments',
        period: { kind: 'upcoming' },
        locale: loc,
        babyId,
        answer: MSG.apptAns(upcoming.length, upcoming[0]),
        calculation: { upcomingCount: upcoming.length, next: upcoming[0] },
        recordRefs: upcoming.map((a) => ({ id: null, at: a.at, type: 'appointment' })),
        sources: [{ id: 'appointments-upcoming', source: 'Authorized local appointments', date: upcoming[0].at }],
        meta: ENGINE_META,
      };
    }

    // 7. Unsupported intent — NEVER return a generic summary
    return {
      status: 'unsupported',
      intent: 'unsupported',
      locale: loc,
      babyId,
      answer: MSG.unsupported,
      sources: [],
      recordRefs: [],
      meta: ENGINE_META,
    };
  }

  function generateSummary(kind, context) {
    const f = context?.facts || {};
    const t = context?.trends || {};
    const obs = context?.observations || [];
    const name = context?.baby?.name || 'Baby';
    const validKinds = ['morning', 'evening', '24h', '7day', 'weeklyDevelopment', 'caregiverHandover', 'pediatricAppointment'];
    if (!validKinds.includes(kind)) throw new Error(`Unsupported summary kind: ${kind}`);

    const base = {
      kind,
      generatedAt: context?.meta?.generatedAt || new Date().toISOString(),
      meta: ENGINE_META,
      facts: f,
      trends: t,
      observations: obs,
      escalationNote: KNOWLEDGE_BASE[0].escalation,
    };

    if (kind === 'morning') {
      return {
        ...base,
        headline: `Morning check-in for ${name}: ${f.totalSleepMin24 || 0} min sleep and ${f.feeds24Count || 0} feed(s) in the last 24h.`,
        sections: { overnightSleepMin: f.totalSleepMin24 || 0, wetDiapers24: f.wetDiapers24 || 0, nextAppointments: f.upcomingAppointments || [] },
      };
    }
    if (kind === 'evening') {
      return {
        ...base,
        headline: `Evening wrap-up for ${name}: ${f.totalMl24 || 0} ml measured across ${f.feeds24Count || 0} feed(s), ${f.diaper24Count || 0} diaper(s).`,
        sections: { totalMl24: f.totalMl24 || 0, diaper24Count: f.diaper24Count || 0, recentNotes: obs.slice(0, 3) },
      };
    }
    if (kind === '24h') {
      return {
        ...base,
        headline: `24h summary for ${name}: ${f.feeds24Count || 0} feeds (${f.totalMl24 || 0} ml measured), ${f.totalSleepMin24 || 0} min sleep, ${f.diaper24Count || 0} diapers.`,
        sections: { feeds24Count: f.feeds24Count || 0, totalMl24: f.totalMl24 || 0, totalSleepMin24: f.totalSleepMin24 || 0, wetDiapers24: f.wetDiapers24 || 0, dirtyDiapers24: f.dirtyDiapers24 || 0 },
      };
    }
    if (kind === '7day') {
      return {
        ...base,
        headline: `7-day trend for ${name}: ${t.feeds7dCount || 0} total feeds (${t.avgFeedsPerDay7d || 0}/day average).`,
        sections: { feeds7dCount: t.feeds7dCount || 0, avgFeedsPerDay7d: t.avgFeedsPerDay7d || 0, latestGrowth: f.latestGrowth },
      };
    }
    if (kind === 'weeklyDevelopment') {
      return {
        ...base,
        headline: `Weekly development for ${name} (${context?.baby?.ageDays ?? 'age unknown'} days): ${obs.length} caregiver observation(s) logged.`,
        sections: { ageDays: context?.baby?.ageDays ?? null, observations: obs, reference: KNOWLEDGE_BASE[3] },
      };
    }
    if (kind === 'caregiverHandover') {
      const hd = context?.handoverDelta || { fallbackTo24h: true, feeds: f.feeds24Count || 0, ml: f.totalMl24 || 0, sleepMin: f.totalSleepMin24 || 0, diapers: f.diaper24Count || 0, observations: obs.slice(0, 5) };
      const scopeLabel = hd.fallbackTo24h ? 'last 24h' : `since ${hd.sinceAt} (other caregiver)`;
      return {
        ...base,
        headline: `Caregiver handover for ${name} (${scopeLabel}): ${hd.feeds} feed(s) (${hd.ml} ml), ${hd.diapers} diaper(s), ${hd.observations.length} note(s).`,
        sections: { whatChanged: hd, whatChanged24h: { feeds: f.feeds24Count || 0, ml: f.totalMl24 || 0, sleepMin: f.totalSleepMin24 || 0, diapers: f.diaper24Count || 0 }, recentObservations: hd.observations, upcomingAppointments: f.upcomingAppointments || [] },
      };
    }
    // pediatricAppointment
    return {
      ...base,
      headline: `Pediatric appointment brief for ${name}: latest growth ${f.latestGrowth ? `${f.latestGrowth.weight_g ?? '—'}g / ${f.latestGrowth.length_cm ?? '—'}cm` : 'not recorded'}, 7-day avg ${t.avgFeedsPerDay7d || 0} feeds/day.`,
      sections: {
        latestGrowth: f.latestGrowth,
        avgFeedsPerDay7d: t.avgFeedsPerDay7d || 0,
        observations: obs,
        suggestedQuestions: [
          'Is the current weight and length trajectory appropriate on WHO 2006 curves?',
          'Are feeding frequency and wet diaper counts aligned with age expectations?',
          'Which upcoming vaccinations or developmental milestones should we watch for next?',
        ],
        references: [KNOWLEDGE_BASE[1], KNOWLEDGE_BASE[3]],
      },
    };
  }

  function createCompanionProvider(opts = {}) {
    if (opts.mode === 'external-paid') {
      throw new Error('Paid external AI providers are disabled by policy (€0 / privacy boundary)');
    }
    return {
      meta: ENGINE_META,
      buildContext: buildBabyContext,
      answer: answerQuestion,
      summarize: generateSummary,
      knowledgeBase: KNOWLEDGE_BASE,
    };
  }

  return { ENGINE_META, KNOWLEDGE_BASE, buildBabyContext, answerQuestion, generateSummary, createCompanionProvider };
});
