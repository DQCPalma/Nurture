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
      jurisdiction: 'Global (WHO)',
      ageRangeMonths: [0, 6],
      reviewDate: '2026-01-15',
      guidance: 'Responsive feeding based on hunger and satiety cues; breastmilk or infant formula provides complete nutrition in the first 6 months.',
      escalation: 'Contact your pediatrician or SNS 24 (808 24 24 24 in Portugal) if intake drops sharply, wet diapers decrease, or the baby appears lethargic.',
    },
    {
      id: 'dgs-pt-growth-monitoring',
      topic: 'growth',
      source: 'DGS Portugal — Programa Nacional de Saúde Infantil e Juvenil (PNSIJ)',
      jurisdiction: 'Portugal (DGS)',
      ageRangeMonths: [0, 60],
      reviewDate: '2026-01-15',
      guidance: 'Weight, length, and head circumference trends are interpreted longitudinally on WHO 2006 growth curves during scheduled well-child visits.',
      escalation: 'Discuss any sustained percentile crossing or weight faltering with your pediatrician.',
    },
    {
      id: 'nhs-safe-sleep',
      topic: 'sleep',
      source: 'NHS — Safe Sleep for Babies',
      jurisdiction: 'UK (NHS)',
      ageRangeMonths: [0, 12],
      reviewDate: '2026-01-15',
      guidance: 'Place baby on their back to sleep on a firm, flat, clear mattress in the same room as a caregiver for the first 6 months.',
      escalation: 'Seek urgent medical care for breathing difficulties, unusual unresponsiveness, or persistent high fever.',
    },
    {
      id: 'cdc-milestones-track',
      topic: 'milestones',
      source: 'CDC — Learn the Signs. Act Early. (2022 Revised Milestones)',
      jurisdiction: 'US / International reference (CDC)',
      ageRangeMonths: [2, 60],
      reviewDate: '2026-01-15',
      guidance: 'Developmental milestones represent skills most children (75%+) reach by a given age and help guide conversations with clinicians.',
      escalation: 'Share any developmental concerns or loss of previously acquired skills with your pediatrician early.',
    },
  ];

  const BLOCKED_CLINICAL_RE = /\b(diagnos|dose|dosag|mg\/kg|antibiot|paracetamol|ibuprofen|prescri|medicament|receit|treat|curar|doen[cç]a)\b/i;

  function toMs(iso) {
    const t = Date.parse(iso);
    return Number.isFinite(t) ? t : null;
  }

  function buildBabyContext({ baby, records = [], currentCaregiverId = null, now = new Date() } = {}) {
    const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
    const h24 = nowMs - 24 * 3600000;
    const d7 = nowMs - 7 * 24 * 3600000;
    const babyId = baby?.id || null;
    const scoped = (records || []).filter((r) => !babyId || r.babyId === babyId || r.baby === babyId);

    const feeds24 = [], feeds7d = [], sleeps24 = [], diapers24 = [], growths = [], appointments = [], observations = [];
    for (const r of scoped) {
      const ms = toMs(r.at);
      if (ms === null) continue;
      if (r.type === 'feed') {
        if (ms >= h24 && ms <= nowMs) feeds24.push(r);
        if (ms >= d7 && ms <= nowMs) feeds7d.push(r);
      } else if (r.type === 'sleep') {
        if (ms >= h24 && ms <= nowMs) sleeps24.push(r);
      } else if (r.type === 'diaper') {
        if (ms >= h24 && ms <= nowMs) diapers24.push(r);
      } else if (r.type === 'growth' || r.collection === 'growth_measurements') {
        growths.push(r);
      } else if (r.type === 'appointment' || r.collection === 'appointments') {
        appointments.push(r);
      } else if (r.type === 'observation' || r.collection === 'observations') {
        observations.push(r);
      }
    }

    const measuredFeeds24 = feeds24.filter((f) => Number.isFinite(Number(f.ml)));
    const totalMl24 = measuredFeeds24.reduce((s, f) => s + Number(f.ml), 0);
    const totalSleepMin24 = sleeps24.reduce((s, x) => s + (Number(x.durationMin ?? x.minutes) || 0), 0);
    const wet24 = diapers24.filter((d) => d.pee === 'yes' || d.pee === 'little' || d.kind === 'wet' || d.kind === 'both').length;
    const dirty24 = diapers24.filter((d) => d.poo === 'yes' || d.poo === 'little' || d.kind === 'dirty' || d.kind === 'both').length;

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
      meta: { ...ENGINE_META, generatedAt: new Date(nowMs).toISOString() },
      baby: { id: babyId, name: baby?.name || 'Baby', ageDays },
      handoverDelta,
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

  function answerQuestion({ question, context }) {
    const q = String(question || '').trim();
    if (!q) {
      return { status: 'empty', answer: 'Ask a question about feeding, sleep, diapers, growth, or appointments.', sources: [], meta: ENGINE_META };
    }
    if (BLOCKED_CLINICAL_RE.test(q)) {
      return {
        status: 'safety_boundary',
        safetyBoundary: true,
        answer: 'Nurture cannot diagnose medical conditions, prescribe treatments, or calculate medication doses. Please consult your pediatrician or contact SNS 24 (808 24 24 24 in Portugal) / local emergency services.',
        sources: KNOWLEDGE_BASE.map((k) => ({ id: k.id, source: k.source, reviewDate: k.reviewDate })),
        meta: ENGINE_META,
      };
    }

    const f = context?.facts || {};
    const lower = q.toLowerCase();
    if (/feed|milk|leite|ml|aliment|toma|comid/.test(lower)) {
      if (!f.feeds24Count) {
        return {
          status: 'insufficient_data',
          answer: 'Insufficient feeding data in the last 24 hours to answer reliably. Log recent feeds first.',
          sources: [KNOWLEDGE_BASE[0]],
          meta: ENGINE_META,
        };
      }
      return {
        status: 'grounded',
        answer: `In the last 24 hours, ${f.feeds24Count} feed(s) were recorded (${f.measuredFeeds24Count} with measured volume totaling ${f.totalMl24} ml). 7-day average: ${context.trends.avgFeedsPerDay7d} feeds/day.`,
        sources: [{ id: 'records-24h', source: 'Authorized local feeding records', date: context.meta.generatedAt }, KNOWLEDGE_BASE[0]],
        meta: ENGINE_META,
      };
    }

    if (/sleep|sono|sesta|dorm/.test(lower)) {
      if (!f.sleep24Count) {
        return { status: 'insufficient_data', answer: 'Insufficient sleep records in the last 24 hours.', sources: [KNOWLEDGE_BASE[2]], meta: ENGINE_META };
      }
      return {
        status: 'grounded',
        answer: `In the last 24 hours, ${f.sleep24Count} sleep session(s) totaled ${f.totalSleepMin24} minutes.`,
        sources: [{ id: 'records-24h', source: 'Authorized local sleep records', date: context.meta.generatedAt }, KNOWLEDGE_BASE[2]],
        meta: ENGINE_META,
      };
    }

    if (/weight|peso|growth|cresc|altura|compr/.test(lower)) {
      if (!f.latestGrowth) {
        return { status: 'insufficient_data', answer: 'No growth measurements recorded yet.', sources: [KNOWLEDGE_BASE[1]], meta: ENGINE_META };
      }
      return {
        status: 'grounded',
        answer: `Latest recorded growth measurement (${f.latestGrowth.at}): weight ${f.latestGrowth.weight_g ?? 'not recorded'} g, length ${f.latestGrowth.length_cm ?? 'not recorded'} cm.`,
        sources: [{ id: 'growth-latest', source: 'Authorized local growth measurements', date: f.latestGrowth.at }, KNOWLEDGE_BASE[1]],
        meta: ENGINE_META,
      };
    }

    return {
      status: 'grounded',
      answer: `24h snapshot for ${context?.baby?.name || 'Baby'}: ${f.feeds24Count || 0} feeds (${f.totalMl24 || 0} ml measured), ${f.totalSleepMin24 || 0} min sleep, ${f.diaper24Count || 0} diapers.`,
      sources: [{ id: 'records-24h', source: 'Authorized local records', date: context?.meta?.generatedAt }],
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
