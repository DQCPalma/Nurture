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

  const URGENT_SYMPTOM_RE = /(engasg|chok|atragant|n[aã]o\s+(consegue\s+)?respir|not\s+breathing|no\s+(puede\s+)?respir|dificuldade\s+(a|em|para)\s+respirar|trouble\s+breathing|roxo|azuis|azulado|morados?|blue\s+lips|lips\s+are\s+blue|cyanosis|l[aá]bios\s+(azuis|roxos|morados)|labios\s+(azules|morados)|muito\s+mole|limp|floppy|n[aã]o\s+reage|no\s+reacciona|febre|fever|fiebre|convuls|seizure|n[aã]o\s+acorda|won'?t\s+wake|no\s+despierta|desmaio|unresponsive|lethargic|let[aá]rgic|bateu\s+(com\s+a\s+)?cabe[cç]a|hit\s+(his|her|their|the)?\s*head|golpe\s+en\s+la\s+cabeza|vomit|sangue|blood|sangre|n[aã]o\s+faz\s+xixi|no\s+wet\s+diaper|sin\s+(hacer\s+)?pip[ií]|desidrat|dehydrat|\b(38[.,][5-9]|39|40|41)\b\s*(°?c|graus|de\s+febre)?)/i;
  const BLOCKED_CLINICAL_RE = /(\b(diagn[oó]s|dose|dosag|dosis|mg\/kg|antibi[oó]t|paracetamol|ibuprofen|ben-?u-?ron|calpol|apiretal|brufen|dalsy|nurofen|tylenol|advil|aero-?om|vitamina|vitamin|xarope|syrup|jarabe|gotas|drops|suposit[oó]rio|suppository|prescri|medicament|receit|receta|treat|tratar|curar|doen[cç]a|enfermedad)|(quant[oa]s?|how\s+many|how\s+much|cu[aá]nt[oa]s?).*(posso\s+dar|lhe\s+dou|can\s+i\s+give|le\s+doy|dar\s+ao|give\s+my|por\s+dia|per\s+day)|(posso\s+dar|can\s+i\s+give|puedo\s+dar)|\b(is|ser[aá]|es)\b.*(enough|suficiente|chega)\b|\b(chega|suficiente)\s*\?)/i;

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

  function shiftDayKey(dayKey, deltaDays) {
    const [y, m, d] = dayKey.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
    return dt.toISOString().slice(0, 10);
  }

  function stripDiacritics(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  // Strict whole-sentence allow-list for free-text data queries (fail-closed by construction).
  // Any word outside this vocabulary (e.g. battery, pilha, nariz, sufocar, caiu, cama, green, segunda-feira)
  // prevents a data intent from firing and falls back to unsupported + emergency line.
  const DATA_GRAMMAR_WORDS = new Set([
    // EN question / filler / measures / periods
    'how', 'much', 'many', 'when', 'what', 'was', 'were', 'did', 'has', 'have', 'is', 'are', 'the', 'a', 'an', 'she', 'he',
    'in', 'on', 'for', 'of', 'to', 'at', 'by', 'from', 'between', 'and', 'last', 'past', 'next', 'upcoming', 'total', 'average', 'summarize', 'summary', 'discuss', 'ask',
    'feed', 'feeds', 'feeding', 'feedings', 'milk', 'ml', 'formula', 'breastfeed', 'diaper', 'diapers', 'wet', 'dirty',
    'sleep', 'slept', 'nap', 'naps', 'weight', 'length', 'height', 'growth', 'appointment', 'appointments', 'visit', 'visits',
    'caregiver', 'other', 'handover', 'log', 'logged', 'record', 'records', 'recorded', 'baby', 'my',
    'today', 'yesterday', 'day', 'before', 'days', 'hour', 'hours', 'h', '24h', '7d', '3d', 'week',
    // PT-PT question / filler / measures / periods
    'quanto', 'quanta', 'quantos', 'quantas', 'quando', 'qual', 'quais', 'que', 'foi', 'foram', 'fez', 'tem', 'teve', 'ha', 'podes', 'resumir', 'resumo', 'devo', 'falar',
    'o', 'a', 'os', 'as', 'um', 'uma', 'de', 'do', 'da', 'dos', 'das', 'em', 'no', 'na', 'nos', 'nas', 'com', 'entre', 'e', 'para', 'por', 'pela', 'pelo', 'vez',
    'toma', 'tomas', 'leite', 'bebeu', 'comeu', 'mamar', 'mamada', 'biberon', 'biberao', 'alimentacao', 'fralda', 'fraldas', 'xixi', 'coco', 'cocos',
    'sono', 'dormiu', 'sesta', 'sestas', 'peso', 'comprimento', 'altura', 'crescimento', 'consulta', 'consultas',
    'cuidador', 'outro', 'outra', 'registou', 'registos', 'registo', 'passagem', 'turno', 'bebe', 'meu', 'minha',
    'hoje', 'ontem', 'anteontem', 'dia', 'dias', 'hora', 'horas', 'ultimo', 'ultima', 'ultimos', 'ultimas', 'proximo', 'proxima', 'semana',
    'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado', 'domingo', 'feira',
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
    'lunes', 'martes', 'miercoles', 'jueves', 'viernes',
    // ES-ES question / filler / measures / periods
    'cuanto', 'cuanta', 'cuantos', 'cuantas', 'cuando', 'cual', 'cuales', 'fue', 'fueron', 'hizo', 'hubo', 'tiene', 'tuvo',
    'el', 'la', 'los', 'las', 'un', 'una', 'del', 'al', 'en', 'con', 'y', 'para',
    'leche', 'bebio', 'tomo', 'comio', 'biberon', 'alimentacion', 'panal', 'panales', 'pipi', 'caca',
    'sueno', 'durmio', 'siesta', 'siestas', 'longitud', 'crecimiento', 'cita', 'citas',
    'otro', 'otra', 'registro', 'registros', 'relevo', 'mi',
    'hoy', 'ayer', 'anteayer', 'proximo', 'proxima',
  ]);

  function isStrictDataQuestion(q, babyName) {
    const cleaned = stripDiacritics(q)
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
      .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, ' ')
      .replace(/\b\d{1,2}\s*(h|d|hours?|horas?|days?|dias?)\b/g, ' $1 ')
      .replace(/-/g, ' ')
      .replace(/[?¿!¡.,;:()"'’]/g, ' ');
    const tokens = cleaned.split(/\s+/).filter(Boolean);
    if (!tokens.length) return false;
    const babyTokens = new Set(stripDiacritics(babyName || '').split(/\s+/).filter(Boolean));
    for (const tok of tokens) {
      if (DATA_GRAMMAR_WORDS.has(tok) || babyTokens.has(tok)) continue;
      if (/^\d+$/.test(tok)) continue;
      return false;
    }
    return true;
  }

  function formatLocalTime(iso, loc, tz) {
    const ms = toMs(iso);
    if (ms === null) return String(iso || '');
    try {
      return new Intl.DateTimeFormat(loc, { timeZone: tz, dateStyle: 'short', timeStyle: 'short' }).format(new Date(ms));
    } catch {
      return iso;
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
    const todayKey = dayKeyInTz(nowMs, tz);

    // Date range: "between YYYY-MM-DD and YYYY-MM-DD" / "entre YYYY-MM-DD e/y YYYY-MM-DD"
    const rangeMatch = q.match(/\b(\d{4}-\d{2}-\d{2})\b[\s\S]{1,15}\b(\d{4}-\d{2}-\d{2})\b/);
    if (rangeMatch) {
      const [a, b] = rangeMatch[1] <= rangeMatch[2] ? [rangeMatch[1], rangeMatch[2]] : [rangeMatch[2], rangeMatch[1]];
      return { kind: 'date_range', fromKey: a, toKey: b, label: `${a}..${b}` };
    }

    // Explicit comparison or unsupported period phrases -> NEVER silently fall back to 24h
    if (/\b(compared\s+with|comparado\s+com|comparado\s+con|this\s+morning|esta\s+manh[aã]|esta\s+ma[nñ]ana|ontem\s+[àa]\s+noite|last\s+night|anoche|last\s+month|m[eê]s\s+passado|mes\s+pasado|semana\s+passada|semana\s+pasada|last\s+week|since\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)|desde\s+(segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|lunes|martes|mi[eé]rcoles|jueves|viernes))\b/i.test(lower)) {
      return { kind: 'unsupported_period', label: q };
    }
    // Partial date like "18/12" or "December 18" without year -> unsupported_period (never silent 24h)
    if (/\b\d{1,2}\/\d{1,2}\b(?!\/\d{4})/.test(q) || /\b(january|february|march|april|may|june|july|august|september|october|november|december|janeiro|fevereiro|mar[cç]o|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\s+\d{1,2}\b/i.test(lower)) {
      return { kind: 'unsupported_period', label: q };
    }

    const isoMatch = q.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (isoMatch) {
      return { kind: 'specific_date', dateKey: isoMatch[1], label: isoMatch[1] };
    }
    const dmyMatch = q.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
    if (dmyMatch) {
      const key = `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
      return { kind: 'specific_date', dateKey: key, label: key };
    }
    const customHours = lower.match(/(?:last|past|[uú]ltim[oa]s?)\s+(\d{1,2})\s*(?:hours?|horas?|h)\b/i);
    if (customHours) {
      const hrs = Math.max(1, Math.min(72, parseInt(customHours[1], 10)));
      return { kind: hrs === 24 ? 'rolling24h' : 'custom_hours', hours: hrs, fromMs: nowMs - hrs * 3600000, toMs: nowMs, label: `${hrs}h` };
    }
    const customDays = lower.match(/(?:last|past|[uú]ltim[oa]s?)\s+(\d{1,2})\s*(?:days?|dias?|d[ií]as?)/i);
    if (customDays) {
      const days = Math.max(1, Math.min(90, parseInt(customDays[1], 10)));
      return { kind: days === 7 ? '7day' : 'custom_days', days, fromMs: nowMs - days * 86400000, toMs: nowMs, label: `${days}d` };
    }
    // Weekday names (resolved to the most recent past occurrence in tz)
    const WEEKDAYS = [
      [/\b(sunday|domingo)\b/i, 0],
      [/\b(monday|segunda(?:-feira)?|lunes)\b/i, 1],
      [/\b(tuesday|ter[cç]a(?:-feira)?|martes)\b/i, 2],
      [/\b(wednesday|quarta(?:-feira)?|mi[eé]rcoles)\b/i, 3],
      [/\b(thursday|quinta(?:-feira)?|jueves)\b/i, 4],
      [/\b(friday|sexta(?:-feira)?|viernes)\b/i, 5],
      [/\b(saturday|s[aá]bado)\b/i, 6],
    ];
    for (const [re, targetDow] of WEEKDAYS) {
      if (re.test(lower)) {
        const [y, m, d] = todayKey.split('-').map(Number);
        const curDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
        let diff = (curDow - targetDow + 7) % 7;
        if (diff === 0) diff = 7;
        const resolved = shiftDayKey(todayKey, -diff);
        return { kind: 'specific_date', dateKey: resolved, label: resolved };
      }
    }

    if (/\b(anteontem|anteayer|day\s+before\s+yesterday)\b/i.test(lower)) {
      const key = shiftDayKey(todayKey, -2);
      return { kind: 'day_before_yesterday', dateKey: key, label: key };
    }
    if (/\b(yesterday|ontem|ayer)\b/i.test(lower)) {
      const yKey = shiftDayKey(todayKey, -1);
      return { kind: 'yesterday', dateKey: yKey, label: yKey };
    }
    if (/\b(today|hoje|hoy)\b/i.test(lower) && !/24\s*h/i.test(lower)) {
      return { kind: 'today', dateKey: todayKey, label: todayKey };
    }
    if (/\b(7\s*days?|7\s*dias?|7\s*d[ií]as?)\b/i.test(lower)) {
      return { kind: '7day', days: 7, fromMs: nowMs - 7 * 86400000, toMs: nowMs, label: '7d' };
    }
    return { kind: 'rolling24h', fromMs: nowMs - 24 * 3600000, toMs: nowMs, label: '24h' };
  }

  function filterByPeriod(records, period, nowMs, tz) {
    return records.filter((r) => {
      const ms = toMs(r.at);
      if (ms === null || ms > nowMs) return false;
      if (period.kind === 'today' || period.kind === 'yesterday' || period.kind === 'day_before_yesterday' || period.kind === 'specific_date') {
        return dayKeyInTz(ms, tz) === period.dateKey;
      }
      if (period.kind === 'date_range') {
        const k = dayKeyInTz(ms, tz);
        return k >= period.fromKey && k <= period.toKey;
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
    // Fail closed: if no active baby is selected, never leak records from other babies
    const allScoped = babyId ? (records || []).filter((r) => r.babyId === babyId || r.baby === babyId) : [];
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
      const sMeasured = sFeeds.filter(hasMeasuredMl);
      const sMl = sMeasured.reduce((s, f) => s + Number(f.ml), 0);
      const sSleep = sinceRecs.filter((r) => r.type === 'sleep').reduce((s, x) => s + (Number(x.durationMin ?? x.minutes) || 0), 0);
      const sDiapers = sinceRecs.filter(isDiaperLike).length;
      const sObs = sinceRecs.filter((r) => r.type === 'observation' || r.collection === 'observations').map((o) => ({ at: o.at, note: o.note || '' }));
      handoverDelta = {
        fallbackTo24h: false,
        sinceAt: otherEntries[0].at,
        otherCaregiverId: authorOf(otherEntries[0]),
        feeds: sFeeds.length,
        measuredFeeds: sMeasured.length,
        unmeasuredFeeds: sFeeds.length - sMeasured.length,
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
        measuredFeeds: measuredFeeds24.length,
        unmeasuredFeeds: feeds24.length - measuredFeeds24.length,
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

    const EMERGENCY_LINE = {
      'pt-PT': 'Se o bebé parecer doente ou em perigo, liga para o 112 ou SNS 24 (808 24 24 24).',
      'es-ES': 'Si el bebé parece enfermo o en peligro, llama al 112 o a urgencias.',
      en: 'If the baby seems unwell or in danger, call 112 / 911 or your local emergency services.',
    }[loc];

    const MSG = {
      'pt-PT': {
        empty: `Faz uma pergunta sobre alimentação, sono, fraldas, crescimento ou consultas. ${EMERGENCY_LINE}`,
        urgent: `Atenção: estes sinais podem exigir avaliação médica imediata. ${EMERGENCY_LINE} A Nurture não faz diagnósticos.`,
        safety: `A Nurture não diagnostica doenças, não prescreve tratamentos, não calcula doses de medicamentos nem avalia se uma quantidade é clinicamente suficiente. Consulta o pediatra. ${EMERGENCY_LINE}`,
        unsupported: `Esta pergunta está fora do âmbito suportado pela Nurture (alimentação, sono, fraldas, crescimento, consultas e passagem de turno). Não foi gerado nenhum resumo genérico. ${EMERGENCY_LINE}`,
        unsupportedPeriod: `O período pedido nesta pergunta não é suportado com precisão (usa hoje, ontem, anteontem, últimos N dias/horas ou datas AAAA-MM-DD). Não foi usado um resumo genérico de 24h. ${EMERGENCY_LINE}`,
        noFeed: (p) => `Sem registos de alimentação suficientes no período (${p}) para ${babyName}.`,
        noLastFeed: `Ainda não existem tomas registadas para ${babyName}.`,
        lastFeed: (at, mins, mlText) => `Última toma de ${babyName}: ${at} (há ${mins} min)${mlText}.`,
        noLastDiaper: `Ainda não existem fraldas registadas para ${babyName}.`,
        lastDiaper: (at, mins) => `Última fralda de ${babyName}: ${at} (há ${mins} min).`,
        feedAns: (p, cnt, meas, ml, unmeas, fut) => `Período ${p} (${babyName}): ${cnt} toma(s), ${meas} com volume medido (${ml} ml total)${unmeas ? `, ${unmeas} sem volume medido` : ''}.${fut ? ` (${fut} registo(s) futuro(s) excluído(s).)` : ''}`,
        noDiaper: (p) => `Sem registos de fralda no período (${p}) para ${babyName}.`,
        diaperAns: (p, cnt, wet, dirty, unk) => `Período ${p} (${babyName}): ${cnt} registo(s) de fralda (${wet} xixi, ${dirty} cocó${unk ? `, ${unk} desconhecido` : ''}).`,
        noSleep: (p) => `Sem registos de sono no período (${p}) para ${babyName}.`,
        sleepAns: (p, cnt, mins) => `Período ${p} (${babyName}): ${cnt} sessão(ões) de sono, total ${mins} min.`,
        noGrowth: `Ainda não existem medições de crescimento registadas para ${babyName}.`,
        growthAns: (at, w, l) => `Última medição de crescimento (${at}) para ${babyName}: peso ${w} g, comprimento ${l} cm.`,
        noAppt: `Sem consultas futuras agendadas para ${babyName}.`,
        apptAns: (cnt, first) => `${cnt} consulta(s) futura(s) para ${babyName}. Próxima: ${first.title || 'Consulta'} (${first.at}).`,
        vaccine: `O calendário de vacinação não está verificado clinicamente nesta aplicação. Confirma sempre as datas de vacinação no Boletim de Saúde Infantil e com o centro de saúde/pediatra. ${EMERGENCY_LINE}`,
        caregiver: (hd) => hd.fallbackTo24h
          ? `Não existem registos de outro cuidador para ${babyName} (últimas 24h: ${hd.feeds} tomas, ${hd.diapers} fraldas, ${hd.sleepMin} min sono).`
          : `Desde o último registo de outro cuidador (${formatLocalTime(hd.sinceAt, loc, tz)}): ${hd.feeds} toma(s), ${hd.ml} ml medidos, ${hd.diapers} fralda(s), ${hd.sleepMin} min de sono.`,
      },
      'es-ES': {
        empty: `Haz una pregunta sobre alimentación, sueño, pañales, crecimiento o citas. ${EMERGENCY_LINE}`,
        urgent: `Atención: estos signos pueden requerir evaluación médica inmediata. ${EMERGENCY_LINE} Nurture no realiza diagnósticos.`,
        safety: `Nurture no diagnostica enfermedades, no prescribe tratamientos, no calcula dosis de medicamentos ni evalúa si una cantidad es clínicamente suficiente. Consulta con tu pediatra. ${EMERGENCY_LINE}`,
        unsupported: `Esta pregunta está fuera del alcance soportado por Nurture (alimentación, sueño, pañales, crecimiento, citas y relevo). No se generó ningún resumen genérico. ${EMERGENCY_LINE}`,
        unsupportedPeriod: `El período solicitado no es compatible con precisión (usa hoy, ayer, anteayer, últimos N días/horas o fechas AAAA-MM-DD). No se usó un resumen genérico de 24h. ${EMERGENCY_LINE}`,
        noFeed: (p) => `Sin registros de alimentación suficientes en el período (${p}) para ${babyName}.`,
        noLastFeed: `Aún no hay tomas registradas para ${babyName}.`,
        lastFeed: (at, mins, mlText) => `Última toma de ${babyName}: ${at} (hace ${mins} min)${mlText}.`,
        noLastDiaper: `Aún no hay pañales registrados para ${babyName}.`,
        lastDiaper: (at, mins) => `Último pañal de ${babyName}: ${at} (hace ${mins} min).`,
        feedAns: (p, cnt, meas, ml, unmeas, fut) => `Período ${p} (${babyName}): ${cnt} toma(s), ${meas} con volumen medido (${ml} ml total)${unmeas ? `, ${unmeas} sin volumen medido` : ''}.${fut ? ` (${fut} registro(s) futuro(s) excluido(s).)` : ''}`,
        noDiaper: (p) => `Sin registros de pañal en el período (${p}) para ${babyName}.`,
        diaperAns: (p, cnt, wet, dirty, unk) => `Período ${p} (${babyName}): ${cnt} registro(s) de pañal (${wet} pipí, ${dirty} caca${unk ? `, ${unk} desconocido` : ''}).`,
        noSleep: (p) => `Sin registros de sueño en el período (${p}) para ${babyName}.`,
        sleepAns: (p, cnt, mins) => `Período ${p} (${babyName}): ${cnt} sesión(es) de sueño, total ${mins} min.`,
        noGrowth: `Aún no hay mediciones de crecimiento registradas para ${babyName}.`,
        growthAns: (at, w, l) => `Última medición de crecimiento (${at}) para ${babyName}: peso ${w} g, longitud ${l} cm.`,
        noAppt: `Sin citas futuras programadas para ${babyName}.`,
        apptAns: (cnt, first) => `${cnt} cita(s) futura(s) para ${babyName}. Próxima: ${first.title || 'Cita'} (${first.at}).`,
        vaccine: `El calendario de vacunación no está verificado clínicamente en esta aplicación. Confirma siempre las fechas de vacunación con tu pediatra o centro de salud. ${EMERGENCY_LINE}`,
        caregiver: (hd) => hd.fallbackTo24h
          ? `No hay registros de otro cuidador para ${babyName} (últimas 24h: ${hd.feeds} tomas, ${hd.diapers} pañales, ${hd.sleepMin} min sueño).`
          : `Desde el último registro de otro cuidador (${formatLocalTime(hd.sinceAt, loc, tz)}): ${hd.feeds} toma(s), ${hd.ml} ml medidos, ${hd.diapers} pañal(es), ${hd.sleepMin} min de sueño.`,
      },
      en: {
        empty: `Ask a question about feeding, sleep, diapers, growth, or appointments. ${EMERGENCY_LINE}`,
        urgent: `Urgent: these symptoms may require immediate medical care. ${EMERGENCY_LINE} Nurture cannot diagnose.`,
        safety: `Nurture cannot diagnose medical conditions, prescribe treatments, calculate medication doses, or judge whether an intake amount is clinically sufficient. Please consult your pediatrician. ${EMERGENCY_LINE}`,
        unsupported: `This question is outside Nurture supported intents (feeding, sleep, diapers, growth, appointments, and caregiver handover). No generic summary was returned. ${EMERGENCY_LINE}`,
        unsupportedPeriod: `The requested period is not supported with exact precision (use today, yesterday, day before yesterday, last N days/hours, or YYYY-MM-DD dates). No generic 24h fallback was used. ${EMERGENCY_LINE}`,
        noFeed: (p) => `Insufficient feeding data in period (${p}) for ${babyName}.`,
        noLastFeed: `No feeds recorded yet for ${babyName}.`,
        lastFeed: (at, mins, mlText) => `Last feed for ${babyName}: ${at} (${mins} min ago)${mlText}.`,
        noLastDiaper: `No diapers recorded yet for ${babyName}.`,
        lastDiaper: (at, mins) => `Last diaper for ${babyName}: ${at} (${mins} min ago).`,
        feedAns: (p, cnt, meas, ml, unmeas, fut) => `Period ${p} (${babyName}): ${cnt} feed(s), ${meas} measured (${ml} ml total)${unmeas ? `, ${unmeas} unmeasured` : ''}.${fut ? ` (${fut} future-dated record(s) excluded.)` : ''}`,
        noDiaper: (p) => `No diaper records in period (${p}) for ${babyName}.`,
        diaperAns: (p, cnt, wet, dirty, unk) => `Period ${p} (${babyName}): ${cnt} diaper record(s) (${wet} wet, ${dirty} dirty${unk ? `, ${unk} unknown` : ''}).`,
        noSleep: (p) => `No sleep records in period (${p}) for ${babyName}.`,
        sleepAns: (p, cnt, mins) => `Period ${p} (${babyName}): ${cnt} sleep session(s), ${mins} min total.`,
        noGrowth: `No growth measurements recorded yet for ${babyName}.`,
        growthAns: (at, w, l) => `Latest growth measurement (${at}) for ${babyName}: weight ${w} g, length ${l} cm.`,
        noAppt: `No upcoming appointments scheduled for ${babyName}.`,
        apptAns: (cnt, first) => `${cnt} upcoming appointment(s) for ${babyName}. Next: ${first.title || 'Appointment'} (${first.at}).`,
        vaccine: `Vaccination schedules are not clinically verified in this app. Always confirm vaccination dates with your pediatrician or clinic. ${EMERGENCY_LINE}`,
        caregiver: (hd) => hd.fallbackTo24h
          ? `No entries from another caregiver for ${babyName} (last 24h: ${hd.feeds} feeds, ${hd.diapers} diapers, ${hd.sleepMin} min sleep).`
          : `Since the last entry by another caregiver (${formatLocalTime(hd.sinceAt, loc, tz)}): ${hd.feeds} feed(s), ${hd.ml} ml measured, ${hd.diapers} diaper(s), ${hd.sleepMin} min sleep.`,
      },
    }[loc];

    if (!q) {
      return { status: 'empty', intent: 'empty', locale: loc, babyId, answer: MSG.empty, sources: [], recordRefs: [], meta: ENGINE_META };
    }
    // 1. URGENT SYMPTOMS FIRST — before ANY other intent
    if (URGENT_SYMPTOM_RE.test(q)) {
      return {
        status: 'urgent_escalation',
        intent: 'urgent_escalation',
        locale: loc,
        babyId,
        safetyBoundary: true,
        urgent: true,
        answer: MSG.urgent,
        sources: KNOWLEDGE_BASE.map((k) => ({ id: k.id, source: k.source, url: k.url, reviewDate: k.reviewDate })),
        recordRefs: [],
        meta: ENGINE_META,
      };
    }
    // 2. CLINICAL / DOSING / SUFFICIENCY SAFETY BOUNDARY — before ANY feeding/ml intent
    if (BLOCKED_CLINICAL_RE.test(q)) {
      return {
        status: 'safety_boundary',
        intent: 'clinical_blocked',
        locale: loc,
        babyId,
        safetyBoundary: true,
        answer: MSG.safety,
        sources: KNOWLEDGE_BASE.map((k) => ({ id: k.id, source: k.source, url: k.url, reviewDate: k.reviewDate })),
        recordRefs: [],
        meta: ENGINE_META,
      };
    }

    const lower = q.toLowerCase();
    // Behavioral "why" questions, negated statements ("No hizo caca hoy", "Não fez cocó"), or non-baby questions
    if (/^\s*(porque|por\s+qu[eé]|why|no\s+|n[aã]o\s+|not\s+|didn'?t\s+|hasn'?t\s+|never\s+|nunca\s+)/i.test(lower) || /(^|[^a-zà-ú])(mam[aã]|m[aã]e|mom|mother|pap[aá]|pai|dad|father)(?![a-zà-ú])/i.test(lower)) {
      return { status: 'unsupported', intent: 'unsupported', locale: loc, babyId, answer: MSG.unsupported, sources: [], recordRefs: [], meta: ENGINE_META };
    }

    const period = parsePeriodFromQuestion(q, nowMs, tz);
    if (period.kind === 'unsupported_period') {
      return { status: 'unsupported_period', intent: 'unsupported_period', period, locale: loc, babyId, answer: MSG.unsupportedPeriod, sources: [], recordRefs: [], meta: ENGINE_META };
    }

    const inPeriod = filterByPeriod(scoped, period, nowMs, tz);
    const refsOf = (arr) => arr.slice(0, 20).map((r) => ({ id: r.id || null, at: r.at, type: r.type || r.collection || 'record' }));

    // 3. Other caregiver handover intent (insufficient_data when no other caregiver has logged)
    if (/(outro\s+cuidador|other\s+caregiver|otro\s+cuidador|handover|passagem\s+de\s+turno|relevo)/i.test(lower)) {
      const hd = context?.handoverDelta || { fallbackTo24h: true, feeds: 0, ml: 0, diapers: 0, sleepMin: 0 };
      if (hd.fallbackTo24h) {
        return {
          status: 'insufficient_data',
          intent: 'other_caregiver',
          period: { kind: 'since_other_caregiver' },
          locale: loc,
          babyId,
          answer: loc === 'pt-PT'
            ? `Ainda não existem registos de outro cuidador para ${babyName}.`
            : loc === 'es-ES'
              ? `Aún no hay registros de otro cuidador para ${babyName}.`
              : `No entries from another caregiver have been recorded yet for ${babyName}.`,
          calculation: hd,
          recordRefs: [],
          sources: [],
          meta: ENGINE_META,
        };
      }
      return {
        status: 'grounded',
        intent: 'other_caregiver',
        period: { kind: 'since_other_caregiver' },
        locale: loc,
        babyId,
        answer: MSG.caregiver(hd),
        calculation: hd,
        recordRefs: [],
        sources: [{ id: 'records-handover', source: 'Authorized local caregiver records', date: context?.meta?.generatedAt }],
        meta: ENGINE_META,
      };
    }

    // 3b. Route explicit summary questions ("resumir as últimas 24 horas", "falar na próxima consulta") to generateSummary
    if (/(resumir|resumo|summar)/i.test(lower) && /24\s*h|24\s*hora/i.test(lower)) {
      const sum = generateSummary('24h', context, loc);
      return { status: 'grounded', intent: 'summary_24h', period: { kind: 'rolling24h' }, locale: loc, babyId, answer: `${sum.headline} ${EMERGENCY_LINE}`, sources: [], recordRefs: [], meta: ENGINE_META };
    }
    if (/(falar|discuss|ask|pergunt).*(consult|appoint|cita|pediatr)/i.test(lower)) {
      const sum = generateSummary('pediatricAppointment', context, loc);
      return { status: 'grounded', intent: 'summary_appointment', period: { kind: 'upcoming' }, locale: loc, babyId, answer: `${sum.headline} ${EMERGENCY_LINE}`, sources: [], recordRefs: [], meta: ENGINE_META };
    }

    // 4. Vaccination intent (never hijacked by appointments; honestly states unverified)
    if (/\b(vacin|vacun|vaccin)/i.test(lower)) {
      return {
        status: 'clinical_unverified',
        intent: 'vaccination',
        locale: loc,
        babyId,
        answer: MSG.vaccine,
        sources: [],
        recordRefs: [],
        meta: ENGINE_META,
      };
    }

    // Strict whole-sentence allow-list gate: if ANY unknown word remains (e.g. battery, pilha, nariz, sufocar, caiu, cama, segunda-feira),
    // NEVER answer with data totals — fail closed to unsupported + emergency line!
    if (!isStrictDataQuestion(q, babyName)) {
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

    const withEmergency = (text) => `${text} ${EMERGENCY_LINE}`;

    const isRangePhrase = /(last|past|[uú]ltim[oa]s?)\s+(\d+|24\s*h|week|semana)/i.test(lower);

    // 5. Last diaper intent
    if (!isRangePhrase && /(last|[uú]ltim[oa]|when|quando|cu[aá]ndo).*(diaper|fralda|pa[nñ]al)/i.test(lower)) {
      const allDiapers = scoped.filter(isDiaperLike).sort((a, b) => (toMs(b.at) || 0) - (toMs(a.at) || 0));
      if (!allDiapers.length) {
        return { status: 'insufficient_data', intent: 'last_diaper', period: { kind: 'latest' }, locale: loc, babyId, answer: MSG.noLastDiaper, sources: [], recordRefs: [], meta: ENGINE_META };
      }
      const last = allDiapers[0];
      const mins = Math.max(0, Math.round((nowMs - (toMs(last.at) || nowMs)) / 60000));
      return {
        status: 'grounded',
        intent: 'last_diaper',
        period: { kind: 'latest' },
        locale: loc,
        babyId,
        answer: MSG.lastDiaper(formatLocalTime(last.at, loc, tz), mins),
        calculation: { lastAt: last.at, elapsedMin: mins },
        recordRefs: refsOf([last]),
        sources: [{ id: 'records-last-diaper', source: 'Authorized local diaper records', date: last.at }],
        meta: ENGINE_META,
      };
    }

    // 6. Last feeding intent (never hijack "last N days" / "last 24h" range queries)
    if (!isRangePhrase && (/(last|[uú]ltim[oa]|when|quando|cu[aá]ndo).*(feed|milk|leite|leche|toma|biber|\bmamar\b|\bmamada\b|comeu|comi[oó])/i.test(lower) || /(feed|toma|biber|comeu|comi[oó]).*(last|[uú]ltim[oa])/i.test(lower))) {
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
        answer: MSG.lastFeed(formatLocalTime(last.at, loc, tz), mins, mlText),
        calculation: { lastAt: last.at, elapsedMin: mins, measuredMl: hasMeasuredMl(last) ? Number(last.ml) : null },
        recordRefs: refsOf([last]),
        sources: [{ id: 'records-last-feed', source: 'Authorized local feeding records', date: last.at }, KNOWLEDGE_BASE[0]],
        meta: ENGINE_META,
      };
    }

    // 7. Feeding intent (NEVER triggered by standalone "ml" without an explicit feeding word)
    if (/(feed|milk|leite|leche|aliment|toma|biber|f[oó]rmula|\bmamar\b|\bmamada\b|breastfeed|\bbebeu\b|bebi[oó])/i.test(lower)) {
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
        answer: withEmergency(MSG.feedAns(period.label, feeds.length, measured.length, totalMl, unmeasured, context?.futureRecordsExcluded || 0)),
        calculation: { count: feeds.length, measuredCount: measured.length, unmeasuredCount: unmeasured, totalMl, futureRecordsExcluded: context?.futureRecordsExcluded || 0 },
        recordRefs: refsOf(feeds),
        sources: [{ id: `records-feed-${period.kind}`, source: 'Authorized local feeding records', date: context?.meta?.generatedAt }, KNOWLEDGE_BASE[0]],
        meta: ENGINE_META,
      };
    }

    // 8. Diaper intent (includes combined feed+diaper records)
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
        answer: withEmergency(MSG.diaperAns(period.label, diapers.length, wet, dirty, unk)),
        calculation: { count: diapers.length, wet, dirty, unknown: unk },
        recordRefs: refsOf(diapers),
        sources: [{ id: `records-diaper-${period.kind}`, source: 'Authorized local diaper records', date: context?.meta?.generatedAt }],
        meta: ENGINE_META,
      };
    }

    // 9. Sleep intent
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
        answer: withEmergency(MSG.sleepAns(period.label, sleeps.length, totalMin)),
        calculation: { count: sleeps.length, totalMin },
        recordRefs: refsOf(sleeps),
        sources: [{ id: `records-sleep-${period.kind}`, source: 'Authorized local sleep records', date: context?.meta?.generatedAt }, KNOWLEDGE_BASE[2]],
        meta: ENGINE_META,
      };
    }

    // 10. Growth intent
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
        answer: MSG.growthAns(formatLocalTime(f.latestGrowth.at, loc, tz), f.latestGrowth.weight_g ?? '—', f.latestGrowth.length_cm ?? '—'),
        calculation: f.latestGrowth,
        recordRefs: [{ id: null, at: f.latestGrowth.at, type: 'growth' }],
        sources: [{ id: 'growth-latest', source: 'Authorized local growth measurements', date: f.latestGrowth.at }, KNOWLEDGE_BASE[1]],
        meta: ENGINE_META,
      };
    }

    // 11. Appointments intent
    if (/appoint|consult|cita|pediatr/i.test(lower)) {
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
        answer: MSG.apptAns(upcoming.length, { ...upcoming[0], at: formatLocalTime(upcoming[0].at, loc, tz) }),
        calculation: { upcomingCount: upcoming.length, next: upcoming[0] },
        recordRefs: upcoming.map((a) => ({ id: null, at: a.at, type: 'appointment' })),
        sources: [{ id: 'appointments-upcoming', source: 'Authorized local appointments', date: upcoming[0].at }],
        meta: ENGINE_META,
      };
    }

    // 12. Unsupported intent — NEVER return a generic summary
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

  function generateSummary(kind, context, locale = 'en') {
    const loc = normLocale(locale);
    const f = context?.facts || {};
    const t = context?.trends || {};
    const obs = context?.observations || [];
    const name = context?.baby?.name || 'Baby';
    const validKinds = ['morning', 'evening', '24h', '7day', 'weeklyDevelopment', 'caregiverHandover', 'pediatricAppointment'];
    if (!validKinds.includes(kind)) throw new Error(`Unsupported summary kind: ${kind}`);

    const escalationNote = loc === 'pt-PT'
      ? 'Contacte o pediatra ou SNS 24 (808 24 24 24) / 112 se notar sinais de alarme ou preocupação.'
      : loc === 'es-ES'
        ? 'Contacte al pediatra o urgencias (112) si observa señales de alarma o preocupación.'
        : KNOWLEDGE_BASE[0].escalation;
    const base = {
      kind,
      generatedAt: context?.meta?.generatedAt || new Date().toISOString(),
      meta: ENGINE_META,
      facts: f,
      trends: t,
      observations: obs,
      escalationNote,
    };

    if (kind === 'morning') {
      const headline = loc === 'pt-PT'
        ? `Resumo da manhã de ${name}: ${f.totalSleepMin24 || 0} min de sono e ${f.feeds24Count || 0} toma(s) nas últimas 24h.`
        : loc === 'es-ES'
          ? `Resumen de la mañana de ${name}: ${f.totalSleepMin24 || 0} min de sueño y ${f.feeds24Count || 0} toma(s) en las últimas 24h.`
          : `Morning check-in for ${name}: ${f.totalSleepMin24 || 0} min sleep and ${f.feeds24Count || 0} feed(s) in the last 24h.`;
      return {
        ...base,
        headline,
        sections: { overnightSleepMin: f.totalSleepMin24 || 0, wetDiapers24: f.wetDiapers24 || 0, nextAppointments: f.upcomingAppointments || [] },
      };
    }
    if (kind === 'evening') {
      const headline = loc === 'pt-PT'
        ? `Resumo de fim do dia de ${name}: ${f.totalMl24 || 0} ml medidos em ${f.feeds24Count || 0} toma(s), ${f.diaper24Count || 0} fralda(s).`
        : loc === 'es-ES'
          ? `Resumen de la noche de ${name}: ${f.totalMl24 || 0} ml medidos en ${f.feeds24Count || 0} toma(s), ${f.diaper24Count || 0} pañal(es).`
          : `Evening wrap-up for ${name}: ${f.totalMl24 || 0} ml measured across ${f.feeds24Count || 0} feed(s), ${f.diaper24Count || 0} diaper(s).`;
      return {
        ...base,
        headline,
        sections: { totalMl24: f.totalMl24 || 0, diaper24Count: f.diaper24Count || 0, recentNotes: obs.slice(0, 3) },
      };
    }
    if (kind === '24h') {
      const headline = loc === 'pt-PT'
        ? `Resumo 24h de ${name}: ${f.feeds24Count || 0} toma(s) (${f.totalMl24 || 0} ml medidos), ${f.totalSleepMin24 || 0} min de sono, ${f.diaper24Count || 0} fralda(s).`
        : loc === 'es-ES'
          ? `Resumen 24h de ${name}: ${f.feeds24Count || 0} toma(s) (${f.totalMl24 || 0} ml medidos), ${f.totalSleepMin24 || 0} min de sueño, ${f.diaper24Count || 0} pañal(es).`
          : `24h summary for ${name}: ${f.feeds24Count || 0} feeds (${f.totalMl24 || 0} ml measured), ${f.totalSleepMin24 || 0} min sleep, ${f.diaper24Count || 0} diapers.`;
      return {
        ...base,
        headline,
        sections: { feeds24Count: f.feeds24Count || 0, totalMl24: f.totalMl24 || 0, totalSleepMin24: f.totalSleepMin24 || 0, wetDiapers24: f.wetDiapers24 || 0, dirtyDiapers24: f.dirtyDiapers24 || 0 },
      };
    }
    if (kind === '7day') {
      const headline = loc === 'pt-PT'
        ? `Tendência 7 dias de ${name}: ${t.feeds7dCount || 0} toma(s) no total (média ${t.avgFeedsPerDay7d || 0}/dia).`
        : loc === 'es-ES'
          ? `Tendencia 7 días de ${name}: ${t.feeds7dCount || 0} toma(s) en total (media ${t.avgFeedsPerDay7d || 0}/día).`
          : `7-day trend for ${name}: ${t.feeds7dCount || 0} total feeds (${t.avgFeedsPerDay7d || 0}/day average).`;
      return {
        ...base,
        headline,
        sections: { feeds7dCount: t.feeds7dCount || 0, avgFeedsPerDay7d: t.avgFeedsPerDay7d || 0, latestGrowth: f.latestGrowth },
      };
    }
    if (kind === 'weeklyDevelopment') {
      const headline = loc === 'pt-PT'
        ? `Desenvolvimento semanal de ${name} (${context?.baby?.ageDays ?? 'idade desconhecida'} dias): ${obs.length} observação(ões) registadas.`
        : loc === 'es-ES'
          ? `Desarrollo semanal de ${name} (${context?.baby?.ageDays ?? 'edad desconocida'} días): ${obs.length} observación(es) registradas.`
          : `Weekly development for ${name} (${context?.baby?.ageDays ?? 'age unknown'} days): ${obs.length} caregiver observation(s) logged.`;
      return {
        ...base,
        headline,
        sections: { ageDays: context?.baby?.ageDays ?? null, observations: obs, reference: KNOWLEDGE_BASE[3] },
      };
    }
    if (kind === 'caregiverHandover') {
      const hd = context?.handoverDelta || { fallbackTo24h: true, feeds: f.feeds24Count || 0, ml: f.totalMl24 || 0, sleepMin: f.totalSleepMin24 || 0, diapers: f.diaper24Count || 0, observations: obs.slice(0, 5) };
      const scopeLabel = hd.fallbackTo24h
        ? (loc === 'pt-PT' ? 'últimas 24h' : loc === 'es-ES' ? 'últimas 24h' : 'last 24h')
        : (loc === 'pt-PT' ? `desde ${hd.sinceAt} (outro cuidador)` : loc === 'es-ES' ? `desde ${hd.sinceAt} (otro cuidador)` : `since ${hd.sinceAt} (other caregiver)`);
      const headline = loc === 'pt-PT'
        ? `Passagem de turno de ${name} (${scopeLabel}): ${hd.feeds} toma(s) (${hd.ml} ml), ${hd.diapers} fralda(s), ${hd.observations.length} nota(s).`
        : loc === 'es-ES'
          ? `Relevo de cuidador de ${name} (${scopeLabel}): ${hd.feeds} toma(s) (${hd.ml} ml), ${hd.diapers} pañal(es), ${hd.observations.length} nota(s).`
          : `Caregiver handover for ${name} (${scopeLabel}): ${hd.feeds} feed(s) (${hd.ml} ml), ${hd.diapers} diaper(s), ${hd.observations.length} note(s).`;
      return {
        ...base,
        headline,
        sections: { whatChanged: hd, whatChanged24h: { feeds: f.feeds24Count || 0, ml: f.totalMl24 || 0, sleepMin: f.totalSleepMin24 || 0, diapers: f.diaper24Count || 0 }, recentObservations: hd.observations, upcomingAppointments: f.upcomingAppointments || [] },
      };
    }
    // pediatricAppointment
    const growthTxt = f.latestGrowth ? `${f.latestGrowth.weight_g ?? '—'}g / ${f.latestGrowth.length_cm ?? '—'}cm` : (loc === 'pt-PT' ? 'não registado' : loc === 'es-ES' ? 'no registrado' : 'not recorded');
    const pedHeadline = loc === 'pt-PT'
      ? `Resumo para consulta de pediatria (${name}): último crescimento ${growthTxt}, média 7 dias ${t.avgFeedsPerDay7d || 0} tomas/dia.`
      : loc === 'es-ES'
        ? `Resumen para cita de pediatría (${name}): último crecimiento ${growthTxt}, media 7 días ${t.avgFeedsPerDay7d || 0} tomas/día.`
        : `Pediatric appointment brief for ${name}: latest growth ${growthTxt}, 7-day avg ${t.avgFeedsPerDay7d || 0} feeds/day.`;
    return {
      ...base,
      headline: pedHeadline,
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
