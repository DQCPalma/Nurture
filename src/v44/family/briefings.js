/* Nurture V5.3 — Local, explainable family briefings (PT-PT / EN / ES). Template text over recorded data.
 * Each line carries the ids of the records behind it. Comparisons appear only when both periods have enough records.
 */
(function (root) {
  'use strict';

  const req = typeof require === 'function';
  const V44 = root.NurtureV44 || {};
  const F = req ? require('./familyEngine.js') : V44.FamilyEngine;
  const GrowthEngine = req ? require('../intelligence/growthEngine.js') : V44.GrowthEngine;
  const Milestones = req ? require('../intelligence/milestonesRegistry.js') : V44.MilestonesRegistry;
  const Contracts = req ? require('../intelligence/contracts.js') : V44.IntelligenceContracts;

  const TYPES = ['daily', 'evening', 'weekly'];
  const D = 86400000;
  const L = {
    title_daily: ['Últimas 24 horas', 'Last 24 hours', 'Últimas 24 horas'],
    title_evening: ['Resumo do dia', 'Evening recap', 'Resumen del día'],
    title_weekly: ['Resumo da semana', 'Weekly summary', 'Resumen de la semana'],
    nutrition: ['Alimentação', 'Nutrition', 'Alimentación'],
    sleep: ['Sono', 'Sleep', 'Sueño'],
    diapers: ['Fraldas', 'Diapers', 'Pañales'],
    growth: ['Crescimento', 'Growth', 'Crecimiento'],
    development: ['Desenvolvimento', 'Development', 'Desarrollo'],
    none: ['Sem registos neste período. Isto não significa que nada aconteceu.', 'Nothing was recorded in this period. That does not mean nothing happened.', 'Sin registros en este periodo. Esto no significa que no ocurriera nada.'],
    feeds: ['Tomas registadas: {n}', 'Feeds recorded: {n}', 'Tomas registradas: {n}'],
    ml: ['Volume medido: {n} ml', 'Measured volume: {n} ml', 'Volumen medido: {n} ml'],
    unmeasured: ['Tomas sem volume medido (não estimado): {n}', 'Feeds with no measured volume (not estimated): {n}', 'Tomas sin volumen medido (no estimado): {n}'],
    sleepTotal: ['Sono registado: {d} · períodos: {n}', 'Sleep recorded: {d} · periods: {n}', 'Sueño registrado: {d} · periodos: {n}'],
    diaperTotal: ['Fraldas registadas: {n} · com xixi: {w} · com cocó: {d}', 'Diapers recorded: {n} · wet: {w} · dirty: {d}', 'Pañales registrados: {n} · con pipí: {w} · con caca: {d}'],
    prior: ['período anterior: {v}', 'earlier period: {v}', 'periodo anterior: {v}'],
    weight: ['Peso: {v} kg', 'Weight: {v} kg', 'Peso: {v} kg'],
    length: ['Comprimento/altura: {v} cm', 'Length/height: {v} cm', 'Longitud/talla: {v} cm'],
    head: ['Perímetro cefálico: {v} cm', 'Head circumference: {v} cm', 'Perímetro cefálico: {v} cm'],
    who: ['referência OMS aproximada P{p}', 'approximate WHO reference P{p}', 'referencia OMS aproximada P{p}'],
    noGrowth: ['Sem novas medições neste período.', 'No new measurements in this period.', 'Sin nuevas mediciones en este periodo.'],
    milestone: ['Observado: {v}', 'Observed: {v}', 'Observado: {v}'],
    noMilestone: ['Sem observações de marcos neste período.', 'No milestone observations in this period.', 'Sin observaciones de hitos en este periodo.'],
    lim_records_only: ['Descreve apenas o que foi registado; cuidados não registados não aparecem.', 'Describes only what was recorded; unrecorded care does not appear.', 'Describe solo lo registrado; los cuidados no registrados no aparecen.'],
    lim_not_comparable: ['Sem comparação onde um dos períodos tem poucos registos.', 'No comparison is shown where either period has too few records.', 'No se muestra comparación cuando alguno de los periodos tiene pocos registros.'],
    lim_missing_days: ['Dias sem qualquer registo: {n} de {t}.', 'Days with no records at all: {n} of {t}.', 'Días sin ningún registro: {n} de {t}.'],
    lim_possible_duplicates: ['Possíveis registos repetidos: {n}. Contam nos totais até serem revistos.', 'Possible repeated records: {n}. They count in totals until reviewed.', 'Posibles registros repetidos: {n}. Cuentan en los totales hasta revisarlos.'],
    lim_not_current: ['Podem faltar registos de outros cuidadores: a sincronização não está confirmada.', 'Records from other caregivers may be missing: sync is not confirmed.', 'Pueden faltar registros de otros cuidadores: la sincronización no está confirmada.'],
    lim_local_only: ['Inclui só os registos deste dispositivo.', 'Includes records from this device only.', 'Incluye solo los registros de este dispositivo.'],
    lim_simulated: ['Dados e sincronização simulados.', 'Simulated data and sync.', 'Datos y sincronización simulados.'],
    lim_not_medical: ['Não substitui avaliação clínica.', 'Not a substitute for clinical assessment.', 'No sustituye una valoración clínica.'],
    baby: ['Bebé', 'Baby', 'Bebé'],
    notes: ['Notas', 'Notes', 'Notas'],
    limits: ['Limitações', 'Limitations', 'Limitaciones'],
    made: ['Gerado localmente pelo Nurture a partir dos registos. Sem IA.', 'Generated locally by Nurture from recorded data. No AI.', 'Generado localmente por Nurture a partir de los registros. Sin IA.'],
  };
  const idx = (loc) => (loc === 'en' ? 1 : loc === 'es-ES' ? 2 : 0);
  const tr = (loc, key, v) => L[key][idx(loc)].replace(/\{(\w+)\}/g, (_, k) => (v && v[k] != null ? String(v[k]) : ''));
  const dur = (min) => { const h = Math.floor(min / 60); const m = Math.round(min % 60); return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m} min`; };
  const dec = (loc, v, n) => new Intl.NumberFormat(loc, { minimumFractionDigits: n, maximumFractionDigits: n }).format(v);

  function periodFor(type, nowMs, timezone) {
    const days = F.dayBounds(nowMs, timezone);
    if (type === 'weekly') return { start: days.startOf(-7), end: days.startOf(0), priorStart: days.startOf(-14), priorEnd: days.startOf(-7) };
    if (type === 'evening') {
      // Same elapsed time yesterday, so a partial day is never compared with a full one.
      const start = days.startOf(0);
      const y = days.startOf(-1);
      return { start, end: nowMs + 1, priorStart: y, priorEnd: Math.min(start, y + (nowMs - start)) };
    }
    // (now − 24 h, now], as on the dashboards; the earlier period is the 24 h before that.
    return { start: nowMs - D + 1, end: nowMs + 1, priorStart: nowMs - 2 * D + 1, priorEnd: nowMs - D + 1 };
  }

  function buildBriefing(input) {
    const cfg = input || {};
    const loc = cfg.locale === 'en' || cfg.locale === 'es-ES' ? cfg.locale : 'pt-PT';
    const type = TYPES.includes(cfg.type) ? cfg.type : 'daily';
    const nowMs = cfg.now == null ? Date.now() : new Date(cfg.now).getTime();
    const data = F.scopeData(cfg.scope || {}, cfg.babies, cfg.records);
    const baby = data.babies.find((b) => b.id === cfg.babyId);
    if (!data.access.canRead || !baby) return { available: false, reason: data.access.reason || 'unknown_baby' };

    const own = data.records.filter((r) => r.babyId === baby.id);
    const p = periodFor(type, nowMs, cfg.timezone);
    const activeSleepStartIso = (cfg.sleepTimers || {})[baby.id] || null;
    const cur = F.aggregate(own, p.start, p.end, { nowMs, activeSleepStartIso });
    const prev = F.aggregate(own, p.priorStart, p.priorEnd, { nowMs });
    const birth = Date.parse(baby.birth || '');
    const priorPreBirth = Number.isFinite(birth) && birth > p.priorStart;
    const days = F.dayBounds(nowMs, cfg.timezone);

    // Comparable only when the same domain was recorded on enough days in both periods.
    const need = type === 'weekly' ? 4 : 1;
    const byId = new Map(own.map((r) => [r.id, r]));
    const daysWith = (ids) => new Set(ids.map((id) => days.keyOf(byId.get(id).ms))).size;
    let skippedComparison = false;
    const prior = (domain, value) => {
      const ok = !priorPreBirth && value != null && daysWith(cur[domain].recordIds) >= need && daysWith(prev[domain].recordIds) >= need;
      if (!ok) skippedComparison = true;
      return ok ? value : null;
    };
    const line = (key, vars, recordIds, earlier) => {
      const text = tr(loc, key, vars);
      return { text: earlier != null ? `${text} (${tr(loc, 'prior', { v: earlier })})` : text, recordIds };
    };
    const none = [line('none', null, [])];

    const f = cur.feeds;
    const feedLines = [];
    if (f.count) {
      feedLines.push(line('feeds', { n: f.count }, f.recordIds, prior('feeds', prev.feeds.count)));
      if (f.measuredMl !== null) feedLines.push(line('ml', { n: f.measuredMl }, f.recordIds, prior('feeds', prev.feeds.measuredMl === null ? null : `${prev.feeds.measuredMl} ml`)));
      if (f.unmeasuredCount) feedLines.push(line('unmeasured', { n: f.unmeasuredCount }, f.recordIds));
    }
    const s = cur.sleep;
    const dp = cur.diapers;
    const sections = [
      { id: 'nutrition', lines: feedLines.length ? feedLines : none },
      { id: 'sleep', lines: s.totalMin === null ? none : [line('sleepTotal', { d: dur(s.totalMin), n: s.episodes }, s.recordIds, prior('sleep', prev.sleep.totalMin === null ? null : dur(prev.sleep.totalMin)))] },
      { id: 'diapers', lines: dp.count ? [line('diaperTotal', { n: dp.count, w: dp.wet, d: dp.dirty }, dp.recordIds, prior('diapers', prev.diapers.count))] : none },
    ];

    const growth = GrowthEngine.analyzeGrowth({ baby, records: own, now: nowMs });
    const growthLines = [];
    for (const metric of ['weight', 'length', 'head']) {
      const pt = growth.latest[metric];
      if (!pt || pt.ms < p.start || pt.ms >= p.end) continue;
      const l = line(metric, { v: metric === 'weight' ? dec(loc, pt.value / 1000, 2) : dec(loc, pt.value, 1) }, [pt.id]);
      if (pt.who && Number.isFinite(pt.who.percentile)) l.text += ` · ${tr(loc, 'who', { p: Math.round(pt.who.percentile) })}`;
      growthLines.push(l);
    }
    if (growthLines.length || type === 'weekly') sections.push({ id: 'growth', lines: growthLines.length ? growthLines : [line('noGrowth', null, [])] });
    if (type === 'weekly') {
      const lines = [];
      for (const id of cur.milestones.recordIds) {
        const [obs] = Milestones.extractMilestoneObservations([byId.get(id)], baby.id).values();
        const def = obs && Milestones.MILESTONES.find((x) => x.id === obs.milestoneId);
        if (def) lines.push(line('milestone', { v: def.label[loc] }, [id]));
      }
      sections.push({ id: 'development', lines: lines.length ? lines : [line('noMilestone', null, [])] });
    }
    for (const sec of sections) sec.title = tr(loc, sec.id);

    const limitations = [tr(loc, 'lim_records_only')];
    const inPeriod = own.filter((r) => r.ms >= p.start && r.ms < p.end && !F.readCoord(r) && r.type !== 'appointment');
    if (skippedComparison) limitations.push(tr(loc, 'lim_not_comparable'));
    if (type === 'weekly') {
      const seen = new Set(inPeriod.map((r) => days.keyOf(r.ms)));
      let total = 0;
      let missing = 0;
      for (let i = -7; i < 0; i++) {
        if (Number.isFinite(birth) && days.startOf(i + 1) <= birth) continue;
        total++;
        if (!seen.has(days.keyOf(days.startOf(i)))) missing++;
      }
      if (missing) limitations.push(tr(loc, 'lim_missing_days', { n: missing, t: total }));
    }
    const dup = F.findPossibleDuplicates(inPeriod).length;
    if (dup) limitations.push(tr(loc, 'lim_possible_duplicates', { n: dup }));
    const fresh = F.computeFreshness(cfg.scope || {}, cfg.sync, nowMs).state;
    if (fresh !== 'synced') limitations.push(tr(loc, fresh === 'simulated' ? 'lim_simulated' : fresh === 'local_only' ? 'lim_local_only' : 'lim_not_current'));
    limitations.push(tr(loc, 'lim_not_medical'));

    const ids = new Set([...sections.flatMap((sec) => sec.lines.flatMap((l) => l.recordIds)), ...cur.notes.recordIds]);
    const generated = [...sections.flatMap((sec) => sec.lines.map((l) => l.text)), ...limitations];
    return {
      available: true, type, locale: loc, title: tr(loc, `title_${type}`), babyId: baby.id, babyName: baby.name,
      period: { startIso: new Date(p.start).toISOString(), endIso: new Date(Math.min(p.end, nowMs)).toISOString() },
      sections, limitations,
      notes: cur.notes.recordIds.map((id) => byId.get(id)).filter((r) => r.note).map((r) => ({ id: r.id, at: r.at, text: r.note })),
      sources: own.filter((r) => ids.has(r.id)).map((r) => ({ id: r.id, type: r.type, at: r.at })),
      method: 'deterministic_local_template',
      // Nurture's own wording must stay non-prescriptive; caregivers' notes are quoted as written.
      languageIssues: generated.flatMap((x) => Contracts.findForbiddenLanguage(x)),
    };
  }

  /** Plain text for an explicit, user-initiated copy/share. Name, caregivers and notes stay out by default. */
  function toShareText(b, opts) {
    const o = opts || {};
    if (!b || !b.available) return '';
    const loc = b.locale;
    const fmt = (iso) => new Date(iso).toLocaleString(loc, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: o.timezone });
    const out = [`${b.title} — ${o.includeName ? b.babyName : tr(loc, 'baby')}`, `${fmt(b.period.startIso)} – ${fmt(b.period.endIso)}`, ''];
    for (const s of b.sections) out.push(s.title, ...s.lines.map((l) => `• ${l.text}`), '');
    if (o.includeNotes && b.notes.length) out.push(tr(loc, 'notes'), ...b.notes.map((n) => `• ${n.text}`), '');
    out.push(tr(loc, 'limits'), ...b.limitations.map((l) => `• ${l}`), '', tr(loc, 'made'));
    return out.join('\n');
  }

  const api = { TYPES, STRINGS: L, periodFor, buildBriefing, toShareText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.NurtureV44 = root.NurtureV44 || {}; root.NurtureV44.FamilyBriefings = api; }
})(typeof window === 'undefined' ? globalThis : window);
