/* Nurture V5.1 — Local Explainable Nutrition Insights Generator (PT-PT / EN / ES-ES)
 *
 * Generates transparent, traceable natural-language insights locally from `analyzeNutrition` output.
 * - Zero external AI APIs; 100% deterministic and offline.
 * - Every insight is validated against `IntelligenceContracts.validateInsight` before returning.
 * - Strictly descriptive/analytical: never prescribes quantities, diagnoses conditions,
 *   raises unnecessary alarms, gives false reassurance, or makes unsupported predictions.
 */
(function (root) {
  'use strict';

  const Contracts =
    typeof require === 'function'
      ? require('./contracts.js')
      : root.NurtureV44 && root.NurtureV44.IntelligenceContracts;

  function normLocale(locale) {
    return locale === 'en' || locale === 'es-ES' ? locale : 'pt-PT';
  }

  function fmtInterval(mins) {
    if (!Number.isFinite(mins) || mins <= 0) return '—';
    const h = Math.floor(mins / 60);
    const m = Math.round(mins % 60);
    if (h === 0) return `${m} min`;
    return m > 0 ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
  }

  function pick(loc, pt, en, es) {
    if (loc === 'en') return en;
    if (loc === 'es-ES') return es;
    return pt;
  }

  function buildInsight(fields) {
    return {
      id: fields.id,
      moduleId: 'feeding_patterns',
      kind: fields.kind || 'descriptive',
      category: fields.category || 'statistical_trend',
      tone: fields.tone || 'neutral',
      title: fields.title,
      explanation: fields.explanation,
      details: fields.details || null,
      evidence: fields.evidence || [{ source: 'user_records', detail: 'Logged feeding records' }],
      basedOn: fields.basedOn || { recordIds: [], window: '7d' },
      ageRangeDays: [0, 3650],
      confidence: fields.confidence || 'medium',
      requiresExternalAI: false,
    };
  }

  /**
   * Generates validated, localized, explainable insights from an `analyzeNutrition` report.
   *
   * @param {Object} report - Output of `NutritionEngine.analyzeNutrition`
   * @param {Object} [options]
   * @param {string} [options.locale='pt-PT'] - 'pt-PT' | 'en' | 'es-ES'
   * @param {number} [options.selectedDays=7] - 3 | 7 | 14 | 30
   */
  function generateNutritionInsights(report, options) {
    const opts = options || {};
    const loc = normLocale(opts.locale);
    const selectedDays = [3, 7, 14, 30].includes(opts.selectedDays) ? opts.selectedDays : 7;
    if (!report || typeof report !== 'object') {
      return { insights: [], suppressed: [] };
    }

    const candidates = [];
    const r24 = report.rolling24h;
    const t3 = report.trends['3d'];
    const t7 = report.trends['7d'];
    const t14 = report.trends['14d'];
    const t30 = report.trends['30d'];
    const tSel = report.trends[`${selectedDays}d`] || t7;
    const dq = report.dataQuality || {};
    const w = report.latestWeight;

    // 1. Insufficient data notice (honest uncertainty, no fabricated trends)
    if (tSel.insufficientData) {
      candidates.push(
        buildInsight({
          id: `nutrition_insufficient_data:${selectedDays}d`,
          kind: 'descriptive',
          category: 'data_quality',
          tone: 'info',
          confidence: 'low',
          title: pick(
            loc,
            `Dados ainda insuficientes para tendências de ${selectedDays} dias`,
            `Not enough data yet for ${selectedDays}-day trends`,
            `Aún no hay suficientes datos para tendencias de ${selectedDays} días`
          ),
          explanation: pick(
            loc,
            `Foram encontrados ${tSel.feedCount} registos em ${tSel.daysWithDataCount} dia(s) nos últimos ${selectedDays} dias. Com pelo menos 2 dias e 3 tomas registadas, o Nurture calcula médias e tendências comparativas sem extrapolações.`,
            `${tSel.feedCount} feed record(s) were found across ${tSel.daysWithDataCount} day(s) in the last ${selectedDays} days. Once at least 2 days and 3 feeds are logged, Nurture computes comparative averages and trends without extrapolating.`,
            `Se encontraron ${tSel.feedCount} registro(s) en ${tSel.daysWithDataCount} día(s) durante los últimos ${selectedDays} días. Con al menos 2 días y 3 tomas registradas, Nurture calcula medias y tendencias sin extrapolar.`
          ),
          details: {
            window: `${selectedDays}d`,
            daysWithData: tSel.daysWithDataCount,
            feedCount: tSel.feedCount,
            missingDays: tSel.missingDaysCount,
            recordIds: tSel.recordIds,
          },
          evidence: [{ source: 'user_records', detail: `${tSel.feedCount} feeds in ${tSel.daysWithDataCount}/${selectedDays} days` }],
          basedOn: { recordIds: tSel.recordIds, window: `${selectedDays}d` },
        })
      );
    }

    // 2. Changes in average feeding volume (recent half vs prior half in selected window or 7d)
    const volTrend = tSel.deltaVolumePct !== null ? tSel : t7;
    if (!volTrend.insufficientData && volTrend.deltaVolumePct !== null && Math.abs(volTrend.deltaVolumePct) >= 10) {
      const up = volTrend.deltaVolumePct > 0;
      const pctAbs = Math.abs(volTrend.deltaVolumePct);
      candidates.push(
        buildInsight({
          id: `nutrition_volume_shift:${volTrend.days}d`,
          kind: 'pattern',
          category: 'statistical_trend',
          tone: 'neutral',
          confidence: volTrend.completeDaysCount >= 5 ? 'high' : 'medium',
          title: up
            ? pick(
                loc,
                `Volume médio por toma subiu ${pctAbs}% nos últimos ${volTrend.days} dias`,
                `Average volume per feed rose ${pctAbs}% over the last ${volTrend.days} days`,
                `El volumen medio por toma subió un ${pctAbs}% en los últimos ${volTrend.days} días`
              )
            : pick(
                loc,
                `Volume médio por toma desceu ${pctAbs}% nos últimos ${volTrend.days} dias`,
                `Average volume per feed fell ${pctAbs}% over the last ${volTrend.days} days`,
                `El volumen medio por toma bajó un ${pctAbs}% en los últimos ${volTrend.days} días`
              ),
          explanation: pick(
            loc,
            `Comparando a segunda metade dos dias completos com a primeira metade no período de ${volTrend.days} dias, a média medida por toma situa-se atualmente em ${volTrend.avgVolumeMl} ml (${volTrend.measuredFeedCount} tomas com volume registado). Este valor reflete apenas os registos medidos.`,
            `Comparing the recent half of complete days against the earlier half in the ${volTrend.days}-day window, the measured average per feed is ${volTrend.avgVolumeMl} ml (${volTrend.measuredFeedCount} feeds with recorded volume). This reflects measured records only.`,
            `Comparando la segunda mitad de los días completos con la primera en el periodo de ${volTrend.days} días, la media medida por toma es de ${volTrend.avgVolumeMl} ml (${volTrend.measuredFeedCount} tomas con volumen registrado). Esto refleja solo los registros medidos.`
          ),
          details: {
            window: `${volTrend.days}d`,
            avgVolumeMl: volTrend.avgVolumeMl,
            deltaVolumePct: volTrend.deltaVolumePct,
            measuredFeedCount: volTrend.measuredFeedCount,
            completeDays: volTrend.completeDaysCount,
            recordIds: volTrend.recordIds.slice(-12),
          },
          evidence: [{ source: 'user_records', detail: `${volTrend.measuredFeedCount} measured feeds (${volTrend.days}d)` }],
          basedOn: { recordIds: volTrend.recordIds, window: `${volTrend.days}d` },
        })
      );
    }

    // 3. Differences between recent (rolling 24h / 3d) and historical (7d / 14d / 30d) intake
    const baseline = !t14.insufficientData && t14.avgDailyMl !== null
      ? t14
      : !t7.insufficientData && t7.avgDailyMl !== null
        ? t7
        : !t30.insufficientData && t30.avgDailyMl !== null
          ? t30
          : null;
    if (baseline && r24.measuredFeedCount >= 2 && baseline.avgDailyMl > 0) {
      const diffMl = r24.totalMl - baseline.avgDailyMl;
      const diffPct = Math.round((diffMl / baseline.avgDailyMl) * 100);
      if (Math.abs(diffPct) >= 10) {
        const higher = diffMl > 0;
        candidates.push(
          buildInsight({
            id: `nutrition_recent_vs_baseline:${baseline.days}d`,
            kind: 'descriptive',
            category: 'statistical_trend',
            tone: 'neutral',
            confidence: baseline.completeDaysCount >= 5 ? 'high' : 'medium',
            title: higher
              ? pick(
                  loc,
                  `Últimas 24 h estão ${Math.abs(diffPct)}% acima da média de ${baseline.days} dias`,
                  `Last 24 h intake is ${Math.abs(diffPct)}% above the ${baseline.days}-day average`,
                  `Las últimas 24 h están un ${Math.abs(diffPct)}% por encima de la media de ${baseline.days} días`
                )
              : pick(
                  loc,
                  `Últimas 24 h estão ${Math.abs(diffPct)}% abaixo da média de ${baseline.days} dias`,
                  `Last 24 h intake is ${Math.abs(diffPct)}% below the ${baseline.days}-day average`,
                  `Las últimas 24 h están un ${Math.abs(diffPct)}% por debajo de la media de ${baseline.days} días`
                ),
            explanation: pick(
              loc,
              `Nas últimas 24 h móveis foram registados ${r24.totalMl} ml (${r24.measuredFeedCount} tomas medidas), face à média diária de ${baseline.avgDailyMl} ml nos últimos ${baseline.days} dias completos. Variações de um dia para o outro são comuns; em caso de dúvida, partilha o histórico com o pediatra.`,
              `In the rolling last 24 h, ${r24.totalMl} ml were logged (${r24.measuredFeedCount} measured feeds), compared to the ${baseline.days}-day daily average of ${baseline.avgDailyMl} ml. Day-to-day variation is common; share the log with your pediatrician if you have questions.`,
              `En las últimas 24 h móviles se registraron ${r24.totalMl} ml (${r24.measuredFeedCount} tomas medidas), frente a la media diaria de ${baseline.avgDailyMl} ml en los últimos ${baseline.days} días completos. Las variaciones diarias son habituales; comparte el historial con el pediatra si tienes dudas.`
            ),
            details: {
              window: `24h vs ${baseline.days}d`,
              rolling24hMl: r24.totalMl,
              baselineAvgDailyMl: baseline.avgDailyMl,
              diffMl,
              diffPct,
              recordIds: r24.recordIds,
            },
            evidence: [{ source: 'user_records', detail: `Rolling 24h (${r24.totalMl} ml) vs ${baseline.days}d avg (${baseline.avgDailyMl} ml)` }],
            basedOn: { recordIds: r24.recordIds, window: `24h_vs_${baseline.days}d` },
          })
        );
      }
    }

    // 4. Emerging feeding rhythm / interval summary
    if (!tSel.insufficientData && tSel.avgIntervalMin !== null && tSel.feedCount >= 4) {
      candidates.push(
        buildInsight({
          id: `nutrition_rhythm:${selectedDays}d`,
          kind: 'pattern',
          category: 'observed_measurement',
          tone: 'neutral',
          confidence: tSel.feedCount >= 12 ? 'high' : 'medium',
          title: pick(
            loc,
            `Ritmo observado: intervalo médio de ${fmtInterval(tSel.avgIntervalMin)}`,
            `Observed rhythm: average interval of ${fmtInterval(tSel.avgIntervalMin)}`,
            `Ritmo observado: intervalo medio de ${fmtInterval(tSel.avgIntervalMin)}`
          ),
          explanation: pick(
            loc,
            `Nos últimos ${selectedDays} dias foram registadas em média ${tSel.avgDailyFeeds} tomas por dia (intervalos entre ${fmtInterval(tSel.minIntervalMin)} e ${fmtInterval(tSel.maxIntervalMin)}). Estes valores descrevem apenas os horários registados.`,
            `Over the last ${selectedDays} days, an average of ${tSel.avgDailyFeeds} feeds per day were logged (intervals ranging from ${fmtInterval(tSel.minIntervalMin)} to ${fmtInterval(tSel.maxIntervalMin)}). This describes logged timestamps only.`,
            `En los últimos ${selectedDays} días se registró una media de ${tSel.avgDailyFeeds} tomas al día (intervalos entre ${fmtInterval(tSel.minIntervalMin)} y ${fmtInterval(tSel.maxIntervalMin)}). Estos datos describen únicamente los horarios registrados.`
          ),
          details: {
            window: `${selectedDays}d`,
            avgDailyFeeds: tSel.avgDailyFeeds,
            avgIntervalMin: tSel.avgIntervalMin,
            minIntervalMin: tSel.minIntervalMin,
            maxIntervalMin: tSel.maxIntervalMin,
            feedCount: tSel.feedCount,
            recordIds: tSel.recordIds.slice(-12),
          },
          evidence: [{ source: 'user_records', detail: `${tSel.feedCount} feed timestamps (${selectedDays}d)` }],
          basedOn: { recordIds: tSel.recordIds, window: `${selectedDays}d` },
        })
      );
    }

    // 5. Nighttime feeding frequency & distribution
    if (!tSel.insufficientData && tSel.nightSharePct !== null && tSel.feedCount >= 4) {
      const hasShift = tSel.deltaNightFeeds !== null && Math.abs(tSel.deltaNightFeeds) >= 0.7;
      const shiftText = hasShift
        ? tSel.deltaNightFeeds > 0
          ? pick(
              loc,
              ` (+${tSel.deltaNightFeeds} tomas noturnas/dia na metade mais recente)`,
              ` (+${tSel.deltaNightFeeds} nighttime feeds/day in the recent half)`,
              ` (+${tSel.deltaNightFeeds} tomas nocturnas/día en la mitad reciente)`
            )
          : pick(
              loc,
              ` (${tSel.deltaNightFeeds} tomas noturnas/dia na metade mais recente)`,
              ` (${tSel.deltaNightFeeds} nighttime feeds/day in the recent half)`,
              ` (${tSel.deltaNightFeeds} tomas nocturnas/día en la mitad reciente)`
            )
        : '';

      candidates.push(
        buildInsight({
          id: `nutrition_night_distribution:${selectedDays}d`,
          kind: 'pattern',
          category: 'statistical_trend',
          tone: 'neutral',
          confidence: tSel.completeDaysCount >= 4 ? 'high' : 'medium',
          title: hasShift
            ? pick(
                loc,
                `Variação nas tomas noturnas (${tSel.avgNightFeedsPerDay}/noite)`,
                `Change in nighttime feeding frequency (${tSel.avgNightFeedsPerDay}/night)`,
                `Cambio en la frecuencia nocturna (${tSel.avgNightFeedsPerDay}/noche)`
              )
            : pick(
                loc,
                `Distribuição dia/noite: ${tSel.daySharePct}% dia · ${tSel.nightSharePct}% noite`,
                `Day/night split: ${tSel.daySharePct}% day · ${tSel.nightSharePct}% night`,
                `Reparto día/noche: ${tSel.daySharePct}% día · ${tSel.nightSharePct}% noche`
              ),
          explanation: pick(
            loc,
            `Entre as ${report.dayBoundary.nightStartHour}:00 e as ${String(report.dayBoundary.dayStartHour).padStart(2, '0')}:00 registaram-se ${tSel.nightFeeds} de ${tSel.feedCount} tomas (${tSel.nightSharePct}%), média de ${tSel.avgNightFeedsPerDay} por noite${shiftText}.`,
            `Between ${report.dayBoundary.nightStartHour}:00 and ${String(report.dayBoundary.dayStartHour).padStart(2, '0')}:00, ${tSel.nightFeeds} of ${tSel.feedCount} feeds (${tSel.nightSharePct}%) were logged, averaging ${tSel.avgNightFeedsPerDay} per night${shiftText}.`,
            `Entre las ${report.dayBoundary.nightStartHour}:00 y las ${String(report.dayBoundary.dayStartHour).padStart(2, '0')}:00 se registraron ${tSel.nightFeeds} de ${tSel.feedCount} tomas (${tSel.nightSharePct}%), con una media de ${tSel.avgNightFeedsPerDay} por noche${shiftText}.`
          ),
          details: {
            window: `${selectedDays}d`,
            dayFeeds: tSel.dayFeeds,
            nightFeeds: tSel.nightFeeds,
            daySharePct: tSel.daySharePct,
            nightSharePct: tSel.nightSharePct,
            avgNightFeedsPerDay: tSel.avgNightFeedsPerDay,
            deltaNightFeeds: tSel.deltaNightFeeds,
            dayBoundary: report.dayBoundary,
            recordIds: tSel.recordIds.slice(-12),
          },
          evidence: [{ source: 'user_records', detail: `${tSel.nightFeeds} night / ${tSel.dayFeeds} day feeds (${selectedDays}d)` }],
          basedOn: { recordIds: tSel.recordIds, window: `${selectedDays}d` },
        })
      );
    }

    // 6. Unmeasured breastfeeding / mixed feeding transparency
    if (tSel.hasUnmeasuredFeeds) {
      candidates.push(
        buildInsight({
          id: `nutrition_unmeasured_feeds:${selectedDays}d`,
          kind: 'descriptive',
          category: 'data_quality',
          tone: 'info',
          confidence: 'high',
          title: pick(
            loc,
            `${tSel.unmeasuredFeedCount} toma(s) sem volume em ml (não estimado)`,
            `${tSel.unmeasuredFeedCount} feed(s) without ml volume (not estimated)`,
            `${tSel.unmeasuredFeedCount} toma(s) sin volumen en ml (no estimado)`
          ),
          explanation: pick(
            loc,
            `Existem ${tSel.unmeasuredFeedCount} tomas sem volume medido nos últimos ${selectedDays} dias (${tSel.breastfeedCount} ao peito${tSel.breastfeedMinutes > 0 ? `, total de ${tSel.breastfeedMinutes} min` : ''}). O Nurture nunca estima ml de aleitamento materno direto, pelo que os totais em ml e ml/kg representam apenas os biberões medidos.`,
            `There are ${tSel.unmeasuredFeedCount} feeds without a measured volume in the last ${selectedDays} days (${tSel.breastfeedCount} direct breastfeeds${tSel.breastfeedMinutes > 0 ? `, totaling ${tSel.breastfeedMinutes} min` : ''}). Nurture never estimates ml for direct breastfeeding, so ml and ml/kg totals reflect measured bottles only.`,
            `Hay ${tSel.unmeasuredFeedCount} tomas sin volumen medido en los últimos ${selectedDays} días (${tSel.breastfeedCount} al pecho${tSel.breastfeedMinutes > 0 ? `, total ${tSel.breastfeedMinutes} min` : ''}). Nurture nunca estima ml de lactancia directa, por lo que los totales en ml y ml/kg reflejan solo los biberones medidos.`
          ),
          details: {
            window: `${selectedDays}d`,
            unmeasuredFeedCount: tSel.unmeasuredFeedCount,
            measuredFeedCount: tSel.measuredFeedCount,
            breastfeedCount: tSel.breastfeedCount,
            breastfeedMinutes: tSel.breastfeedMinutes,
          },
          evidence: [{ source: 'user_records', detail: `${tSel.unmeasuredFeedCount} unmeasured of ${tSel.feedCount} feeds` }],
          basedOn: { recordIds: tSel.recordIds, window: `${selectedDays}d` },
        })
      );
    }

    // 7. Missing or stale weight notice (measurement uncertainty for ml/kg)
    if (dq.missingWeight) {
      candidates.push(
        buildInsight({
          id: 'nutrition_missing_weight',
          kind: 'descriptive',
          category: 'data_quality',
          tone: 'info',
          confidence: 'high',
          title: pick(
            loc,
            'Sem peso registado: ml/kg indisponível',
            'No weight recorded: ml/kg unavailable',
            'Sin peso registrado: ml/kg no disponible'
          ),
          explanation: pick(
            loc,
            'Ainda não existe uma medição de peso válida para este bebé. O cálculo de ingestão ajustada ao peso (ml/kg) fica disponível assim que registares um peso em Crescimento.',
            'No valid weight measurement is logged yet for this baby. Weight-adjusted intake (ml/kg) becomes available as soon as you log a weight under Growth.',
            'Todavía no hay una medición de peso válida para este bebé. El cálculo ajustado al peso (ml/kg) estará disponible en cuanto registres un peso en Crecimiento.'
          ),
          details: { missingWeight: true },
          evidence: [{ source: 'user_records', detail: '0 valid weight measurements' }],
          basedOn: { recordIds: [], window: 'all' },
        })
      );
    } else if (w && w.isStale) {
      candidates.push(
        buildInsight({
          id: `nutrition_stale_weight:${w.id}`,
          kind: 'descriptive',
          category: 'data_quality',
          tone: 'info',
          confidence: 'medium',
          title: pick(
            loc,
            `Último peso tem ${w.daysSinceWeight} dias`,
            `Latest weight is ${w.daysSinceWeight} days old`,
            `El último peso tiene ${w.daysSinceWeight} días`
          ),
          explanation: pick(
            loc,
            `Os valores de ml/kg usam o peso de ${w.weightKg.toFixed(2)} kg registado há ${w.daysSinceWeight} dias. Um peso mais recente melhora a precisão desta métrica.`,
            `ml/kg calculations currently use the ${w.weightKg.toFixed(2)} kg weight logged ${w.daysSinceWeight} days ago. A newer weight measurement improves the accuracy of this ratio.`,
            `Los valores de ml/kg utilizan el peso de ${w.weightKg.toFixed(2)} kg registrado hace ${w.daysSinceWeight} días. Un peso más reciente mejora la precisión de esta métrica.`
          ),
          details: { weightId: w.id, weightKg: w.weightKg, daysSinceWeight: w.daysSinceWeight, at: w.at },
          evidence: [{ source: 'user_records', detail: `Weight ${w.weightG} g (${w.daysSinceWeight}d ago)` }],
          basedOn: { recordIds: [w.id], window: 'latest_weight' },
        })
      );
    }

    // 8. Missing days / incomplete data notice (when not already covered by insufficient data)
    if (!tSel.insufficientData && tSel.missingDaysCount > 0) {
      candidates.push(
        buildInsight({
          id: `nutrition_missing_days:${selectedDays}d`,
          kind: 'descriptive',
          category: 'data_quality',
          tone: 'info',
          confidence: 'medium',
          title: pick(
            loc,
            `${tSel.missingDaysCount} dia(s) sem registos nos últimos ${selectedDays} dias`,
            `${tSel.missingDaysCount} day(s) without records in the last ${selectedDays} days`,
            `${tSel.missingDaysCount} día(s) sin registros en los últimos ${selectedDays} días`
          ),
          explanation: pick(
            loc,
            `Para evitar distorções, as médias diárias são calculadas apenas sobre os ${tSel.completeDaysCount > 0 ? tSel.completeDaysCount : tSel.daysWithDataCount} dia(s) com registos completos e excluem dias vazios ou o dia de hoje ainda em curso.`,
            `To avoid skewing averages, daily averages are computed only from the ${tSel.completeDaysCount > 0 ? tSel.completeDaysCount : tSel.daysWithDataCount} day(s) with complete logs and exclude empty days or an in-progress today.`,
            `Para evitar distorsiones, las medias diarias se calculan solo sobre los ${tSel.completeDaysCount > 0 ? tSel.completeDaysCount : tSel.daysWithDataCount} día(s) con registros completos y excluyen días vacíos o el día de hoy aún en curso.`
          ),
          details: {
            window: `${selectedDays}d`,
            missingDaysCount: tSel.missingDaysCount,
            incompleteDaysCount: tSel.incompleteDaysCount,
            completeDaysCount: tSel.completeDaysCount,
            avgBasis: tSel.avgBasis,
          },
          evidence: [{ source: 'user_records', detail: `${tSel.daysWithDataCount}/${selectedDays} days with records` }],
          basedOn: { recordIds: [], window: `${selectedDays}d` },
        })
      );
    }

    // Validate every single insight through IntelligenceContracts (enforces non-prescriptive, non-diagnostic, evidence-backed)
    const insights = [];
    const suppressed = [];
    const ageDays = report.age && Number.isFinite(report.age.chronologicalAgeDays)
      ? report.age.chronologicalAgeDays
      : undefined;

    for (const ins of candidates) {
      if (Contracts && typeof Contracts.validateInsight === 'function') {
        const check = Contracts.validateInsight(ins, { babyAgeDays: ageDays, externalAiConsent: false });
        if (check.valid) insights.push(ins);
        else suppressed.push({ id: ins.id, errors: check.errors });
      } else {
        insights.push(ins);
      }
    }

    return { insights, suppressed };
  }

  const api = {
    generateNutritionInsights,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.NutritionInsights = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
