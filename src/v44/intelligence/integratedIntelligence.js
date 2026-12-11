/* Nurture V5.2 — Integrated Local-First Baby Intelligence Layer
 *
 * Unifies Nutrition, Growth (WHO), Sleep, Diapers, and Developmental Milestone Observations
 * for a single strictly isolated baby.
 * - Generates explainable, evidence-backed descriptive insights in PT-PT / EN / ES-ES.
 * - Every insight is validated through `IntelligenceContracts.validateInsight`.
 * - Never infers causation from correlation, never diagnoses, never prescribes.
 * - Zero external AI APIs; 100% deterministic and offline.
 */
(function (root) {
  'use strict';

  const Contracts =
    (typeof require === 'function' ? require('./contracts.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.IntelligenceContracts);
  const NutritionEngine =
    (typeof require === 'function' ? require('./nutritionEngine.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.NutritionEngine);
  const NutritionInsights =
    (typeof require === 'function' ? require('./nutritionInsights.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.NutritionInsights);
  const GrowthEngine =
    (typeof require === 'function' ? require('./growthEngine.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.GrowthEngine);
  const SleepEngine =
    (typeof require === 'function' ? require('./sleepEngine.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.SleepEngine);
  const DiaperEngine =
    (typeof require === 'function' ? require('./diaperEngine.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.DiaperEngine);
  const MilestonesRegistry =
    (typeof require === 'function' ? require('./milestonesRegistry.js') : null) ||
    (root.NurtureV44 && root.NurtureV44.MilestonesRegistry);

  const ENGINE_VERSION = '5.2.0';

  function normLocale(locale) {
    return locale === 'en' || locale === 'es-ES' ? locale : 'pt-PT';
  }

  function pick(loc, pt, en, es) {
    if (loc === 'en') return en;
    if (loc === 'es-ES') return es;
    return pt;
  }

  function fmtDur(min) {
    if (!Number.isFinite(min) || min <= 0) return '—';
    const h = Math.floor(min / 60);
    const m = Math.round(min % 60);
    if (h === 0) return `${m} min`;
    return m > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
  }

  /**
   * Computes unified baby intelligence across all 5 local domains.
   */
  function analyzeBaby(input) {
    const cfg = input || {};
    const baby = cfg.baby || null;
    const loc = normLocale(cfg.locale);
    const selectedDays = [3, 7, 14, 30].includes(cfg.selectedDays) ? cfg.selectedDays : 7;
    const allRecords = Array.isArray(cfg.records) ? cfg.records : [];

    // Strict baby isolation at the unified boundary
    const isolatedRecords = baby && baby.id
      ? allRecords.filter((r) => (r.babyId ?? r.baby) === baby.id)
      : [];

    const nutrition = NutritionEngine.analyzeNutrition({
      baby,
      records: isolatedRecords,
      now: cfg.now,
      timezone: cfg.timezone,
    });
    const growth = GrowthEngine.analyzeGrowth({
      baby,
      records: isolatedRecords,
      now: cfg.now,
    });
    const sleep = SleepEngine.analyzeSleep({
      baby,
      records: isolatedRecords,
      now: cfg.now,
      timezone: cfg.timezone,
      activeSleepStartIso: cfg.activeSleepStartIso || null,
    });
    const diapers = DiaperEngine.analyzeDiapers({
      baby,
      records: isolatedRecords,
      now: cfg.now,
      timezone: cfg.timezone,
    });
    const milestones = MilestonesRegistry.buildMilestoneView({
      baby,
      records: isolatedRecords,
      chronologicalAgeDays: growth.age?.chronologicalAgeDays,
      correctedAgeDays: growth.age?.correctedAgeApplicable ? growth.age.correctedAgeDays : null,
      locale: loc,
    });

    const nutritionIns = NutritionInsights.generateNutritionInsights(nutrition, {
      locale: loc,
      selectedDays,
    });

    const crossCandidates = [];
    const ageDays = growth.age && Number.isFinite(growth.age.chronologicalAgeDays)
      ? growth.age.chronologicalAgeDays
      : undefined;

    // 1. Growth velocity & WHO reference observation
    if (growth.latest.weight) {
      const lw = growth.latest.weight;
      const vel = growth.velocities.weight;
      const whoPart = lw.who && lw.who.percentile !== null
        ? pick(
            loc,
            ` (referência estatística OMS, aproximada: P${Math.round(lw.who.percentile)}, z=${lw.who.z})`,
            ` (approximate WHO statistical reference: P${Math.round(lw.who.percentile)}, z=${lw.who.z})`,
            ` (referencia estadística OMS, aproximada: P${Math.round(lw.who.percentile)}, z=${lw.who.z})`
          )
        : '';
      const velPart = vel.hasEnoughPoints && vel.latestRate !== null
        ? pick(
            loc,
            ` Ritmo observado entre as últimas medições: ${vel.latestRate} g/dia (${vel.latestWeekly} g/semana).`,
            ` Observed rate between recent measurements: ${vel.latestRate} g/day (${vel.latestWeekly} g/week).`,
            ` Ritmo observado entre las últimas mediciones: ${vel.latestRate} g/día (${vel.latestWeekly} g/semana).`
          )
        : '';

      crossCandidates.push({
        id: `growth_weight_summary:${lw.id}`,
        moduleId: 'growth_trends',
        kind: 'descriptive',
        category: 'observed_measurement',
        title: pick(
          loc,
          `Peso mais recente: ${(lw.value / 1000).toFixed(2)} kg`,
          `Latest recorded weight: ${(lw.value / 1000).toFixed(2)} kg`,
          `Último peso registrado: ${(lw.value / 1000).toFixed(2)} kg`
        ),
        explanation: pick(
          loc,
          `Medição registada a ${(lw.value / 1000).toFixed(2)} kg${whoPart}.${velPart} Os percentis OMS descrevem distribuições populacionais e não constituem avaliação clínica.`,
          `Recorded at ${(lw.value / 1000).toFixed(2)} kg${whoPart}.${velPart} WHO percentiles describe population distributions and are not a clinical evaluation.`,
          `Registrado en ${(lw.value / 1000).toFixed(2)} kg${whoPart}.${velPart} Los percentiles OMS describen distribuciones poblacionales y no constituyen una evaluación clínica.`
        ),
        evidence: [
          { source: 'user_records', detail: `${growth.series.weight.length} weight measurement(s)` },
          ...(lw.who && lw.who.eligible ? [{ source: 'who_growth_standards', detail: `WHO 2006 (${lw.ageBasis} age)` }] : []),
        ],
        basedOn: { recordIds: growth.series.weight.map((p) => p.id), window: 'all_growth' },
        ageRangeDays: [0, 3650],
        confidence: growth.series.weight.length >= 3 ? 'high' : 'medium',
        requiresExternalAI: false,
      });
    }

    // 2. Sleep pattern observation
    const st = sleep.trends[`${selectedDays}d`] || sleep.trends['7d'];
    if (!st.insufficientData && st.avgDailyMin !== null) {
      const shiftText =
        st.deltaSleepPct !== null && Math.abs(st.deltaSleepPct) >= 12
          ? pick(
              loc,
              ` A metade mais recente variou ${st.deltaSleepPct > 0 ? '+' : ''}${st.deltaSleepPct}% face à metade anterior.`,
              ` The recent half differed by ${st.deltaSleepPct > 0 ? '+' : ''}${st.deltaSleepPct}% compared with the earlier half.`,
              ` La mitad reciente varió un ${st.deltaSleepPct > 0 ? '+' : ''}${st.deltaSleepPct}% frente a la mitad anterior.`
            )
          : '';

      crossCandidates.push({
        id: `sleep_summary:${selectedDays}d`,
        moduleId: 'sleep_patterns',
        kind: 'pattern',
        category: 'statistical_trend',
        title: pick(
          loc,
          `Sono observado (${selectedDays}d): média de ${fmtDur(st.avgDailyMin)}/dia`,
          `Observed sleep (${selectedDays}d): average ${fmtDur(st.avgDailyMin)}/day`,
          `Sueño observado (${selectedDays}d): media de ${fmtDur(st.avgDailyMin)}/día`
        ),
        explanation: pick(
          loc,
          `Média de ${st.avgEpisodesPerDay} períodos/dia (${fmtDur(st.avgDayMin)} de dia · ${fmtDur(st.avgNightMin)} de noite), maior período registado de ${fmtDur(st.longestStretchMin)}.${shiftText} Apenas descreve registos observados.`,
          `Average ${st.avgEpisodesPerDay} episodes/day (${fmtDur(st.avgDayMin)} daytime · ${fmtDur(st.avgNightMin)} nighttime), longest recorded stretch ${fmtDur(st.longestStretchMin)}.${shiftText} Describes logged records only.`,
          `Media de ${st.avgEpisodesPerDay} episodios/día (${fmtDur(st.avgDayMin)} de día · ${fmtDur(st.avgNightMin)} de noche), tramo más largo registrado de ${fmtDur(st.longestStretchMin)}.${shiftText} Solo describe registros observados.`
        ),
        evidence: [{ source: 'user_records', detail: `${st.daysWithDataCount}/${selectedDays} days with sleep logs` }],
        basedOn: { recordIds: st.recordIds, window: `${selectedDays}d` },
        ageRangeDays: [0, 3650],
        confidence: st.observedDaysCount >= 4 ? 'high' : 'medium',
        requiresExternalAI: false,
      });
    }

    if (sleep.dataQuality.overlapCount > 0) {
      crossCandidates.push({
        id: 'sleep_overlap_notice',
        moduleId: 'sleep_patterns',
        kind: 'descriptive',
        category: 'data_quality',
        title: pick(
          loc,
          `${sleep.dataQuality.overlapCount} registo(s) de sono sobrepostos ajustados`,
          `${sleep.dataQuality.overlapCount} overlapping sleep record(s) merged`,
          `${sleep.dataQuality.overlapCount} registro(s) de sueño superpuestos ajustados`
        ),
        explanation: pick(
          loc,
          'Foram detetados períodos de sono com horários sobrepostos. Os intervalos foram consolidados para evitar dupla contagem no total diário.',
          'Overlapping sleep intervals were detected and merged in totals to avoid double-counting daily sleep.',
          'Se detectaron periodos de sueño superpuestos y se consolidaron para evitar el doble conteo en el total diario.'
        ),
        evidence: [{ source: 'user_records', detail: `${sleep.dataQuality.overlapCount} overlapping intervals` }],
        basedOn: { recordIds: [], window: 'all_sleep' },
        ageRangeDays: [0, 3650],
        confidence: 'high',
        requiresExternalAI: false,
      });
    }

    // 3. Diaper & feeding descriptive pairing (non-diagnostic)
    const dt = diapers.trends[`${selectedDays}d`] || diapers.trends['7d'];
    if (!dt.insufficientData && dt.avgDailyWet !== null) {
      crossCandidates.push({
        id: `diaper_care_summary:${selectedDays}d`,
        moduleId: 'family_summary',
        kind: 'descriptive',
        category: 'observed_measurement',
        title: pick(
          loc,
          `Fraldas (${selectedDays}d): média de ${dt.avgDailyWet} molhadas e ${dt.avgDailyDirty} sujas/dia`,
          `Diapers (${selectedDays}d): average ${dt.avgDailyWet} wet and ${dt.avgDailyDirty} dirty/day`,
          `Pañales (${selectedDays}d): media de ${dt.avgDailyWet} mojados y ${dt.avgDailyDirty} sucios/día`
        ),
        explanation: pick(
          loc,
          `No mesmo período foram registadas em média ${dt.avgDailyFeeds} tomas/dia. Estes números são apenas descritivos e não estabelecem relação causal nem avaliação médica.`,
          `Over the same window, an average of ${dt.avgDailyFeeds} feeds/day were logged. These figures are purely descriptive and do not establish causation or medical assessment.`,
          `En el mismo periodo se registró una media de ${dt.avgDailyFeeds} tomas/día. Estas cifras son puramente descriptivas y no establecen causalidad ni valoración médica.`
        ),
        evidence: [{ source: 'user_records', detail: `${dt.daysWithDataCount} days with diaper records` }],
        basedOn: { recordIds: dt.recordIds, window: `${selectedDays}d` },
        ageRangeDays: [0, 3650],
        confidence: dt.daysWithDataCount >= 4 ? 'high' : 'medium',
        requiresExternalAI: false,
      });
    }

    // Validate every cross-domain insight through IntelligenceContracts
    const validatedCross = [];
    const suppressed = [...(nutritionIns.suppressed || [])];
    for (const ins of crossCandidates) {
      if (Contracts && typeof Contracts.validateInsight === 'function') {
        const check = Contracts.validateInsight(ins, { babyAgeDays: ageDays, externalAiConsent: false });
        if (check.valid) validatedCross.push(ins);
        else suppressed.push({ id: ins.id, errors: check.errors });
      } else {
        validatedCross.push(ins);
      }
    }

    // Unified daily & weekly summary (last 7 days)
    const dailySummary7d = (nutrition.trends['7d'].dailySeries || []).map((nd, idx) => {
      const sd = (sleep.trends['7d'].dailySeries || [])[idx] || {};
      const dd = (diapers.trends['7d'].dailySeries || [])[idx] || {};
      return {
        dayKey: nd.dayKey,
        isPreBirth: nd.isPreBirth,
        feeds: nd.feedCount,
        measuredMl: nd.totalMl,
        intakeState: nd.intakeState,
        sleepMin: sd.totalMin ?? null,
        sleepEpisodes: sd.episodeCount || 0,
        wetDiapers: dd.totalWet || 0,
        dirtyDiapers: dd.totalDirty || 0,
      };
    });

    const weeklySummary = {
      days: 7,
      avgDailyMeasuredMl: nutrition.trends['7d'].avgDailyMl,
      avgDailyFeeds: nutrition.trends['7d'].avgDailyFeeds,
      avgDailySleepMin: sleep.trends['7d'].avgDailyMin,
      avgDailyWetDiapers: diapers.trends['7d'].avgDailyWet,
      avgDailyDirtyDiapers: diapers.trends['7d'].avgDailyDirty,
      latestWeightG: growth.latest.weight ? growth.latest.weight.value : null,
      milestonesObservedCount: milestones.observedCount,
    };

    return {
      engineVersion: ENGINE_VERSION,
      babyId: baby ? baby.id : null,
      nutrition,
      growth,
      sleep,
      diapers,
      milestones,
      insights: [...validatedCross, ...(nutritionIns.insights || [])],
      suppressedInsights: suppressed,
      dailySummary7d,
      weeklySummary,
    };
  }

  const api = {
    ENGINE_VERSION,
    analyzeBaby,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.IntegratedIntelligence = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
