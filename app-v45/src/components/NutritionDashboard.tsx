import React, { useMemo, useState } from 'react';
import NutritionEngine from '@v44/intelligence/nutritionEngine.js';
import NutritionInsights from '@v44/intelligence/nutritionInsights.js';
import NutritionKnowledge from '@v44/intelligence/nutritionKnowledge.js';
import type { BabyProfile, CareRecordItem } from '../types';
import { formatDuration, methodLabel } from '../lib/nurtureHelpers';
import { formatLocalizedShortDate, translate, type Locale } from '../lib/i18n';

type PeriodDays = 3 | 7 | 14 | 30;
type ChartMetric = 'ml' | 'mlPerKg';

interface NutritionDashboardProps {
  baby: BabyProfile;
  records: CareRecordItem[];
  latestGrowth: CareRecordItem | null;
  whoPercentile: number | null;
  locale: Locale;
  onLogGrowth: () => void;
  onLogFeed: () => void;
}

import { calculateCalendarAge } from '../lib/nurtureHelpers';

function fmtDaysAge(days: number | null, locale: Locale, birthStr?: string): string {
  if (birthStr) {
    const cal = calculateCalendarAge(birthStr);
    if (cal) {
      const mUnit = locale === 'en' ? (cal.months === 1 ? 'month' : 'months') : locale === 'es-ES' ? (cal.months === 1 ? 'mes' : 'meses') : (cal.months === 1 ? 'mês' : 'meses');
      const dUnit = locale === 'en' ? (cal.days === 1 ? 'day' : 'days') : locale === 'es-ES' ? (cal.days === 1 ? 'día' : 'días') : (cal.days === 1 ? 'dia' : 'dias');
      if (cal.months === 0) return `${cal.days} ${dUnit}`;
      return cal.days > 0 ? `${cal.months} ${mUnit} ${cal.days} ${dUnit}` : `${cal.months} ${mUnit}`;
    }
  }
  if (days === null || !Number.isFinite(days)) return '—';
  const unit = locale === 'en' ? (days === 1 ? 'day' : 'days') : locale === 'es-ES' ? (days === 1 ? 'día' : 'días') : (days === 1 ? 'dia' : 'dias');
  return `${days} ${unit}`;
}

export const NutritionDashboard: React.FC<NutritionDashboardProps> = ({
  baby,
  records,
  latestGrowth,
  whoPercentile,
  locale,
  onLogGrowth,
  onLogFeed,
}) => {
  const t = (k: string) => translate(locale, k);
  const [periodDays, setPeriodDays] = useState<PeriodDays>(7);
  const [chartMetric, setChartMetric] = useState<ChartMetric>('ml');
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  const report = useMemo(() => {
    return NutritionEngine.analyzeNutrition({
      baby,
      records,
    });
  }, [baby, records]);

  const { insights } = useMemo(() => {
    return NutritionInsights.generateNutritionInsights(report, {
      locale,
      selectedDays: periodDays,
    });
  }, [report, locale, periodDays]);

  const references = useMemo(() => {
    return NutritionKnowledge.getApplicableReferences({
      chronologicalAgeDays: report.age?.chronologicalAgeDays,
      correctedAgeDays: report.age?.correctedAgeDays,
      feedingModes: report.activeFeedingModes,
      isPreterm: report.age?.isPreterm,
      locale,
    });
  }, [report, locale]);

  const safetyNotice = useMemo(() => NutritionKnowledge.getSafetyNotice(locale), [locale]);

  const activeTrend = report.trends[`${periodDays}d`] || report.trends['7d'];
  const dailySeries: any[] = activeTrend.dailySeries || [];
  const canShowMlPerKg = Boolean(report.latestWeight);
  const effectiveMetric: ChartMetric = chartMetric === 'mlPerKg' && canShowMlPerKg ? 'mlPerKg' : 'ml';

  const inspectedDay = useMemo(() => {
    if (!dailySeries.length) return null;
    if (selectedDayKey) {
      const found = dailySeries.find((d) => d.dayKey === selectedDayKey);
      if (found) return found;
    }
    return dailySeries[dailySeries.length - 1];
  }, [dailySeries, selectedDayKey]);

  // Weekly rollups when viewing 14d or 30d
  const weeklyRollups = useMemo(() => {
    if (periodDays < 14 || !dailySeries.length) return [];
    const chunks: any[] = [];
    for (let i = dailySeries.length; i > 0; i -= 7) {
      const startIdx = Math.max(0, i - 7);
      const slice = dailySeries.slice(startIdx, i);
      const complete = slice.filter((d) => d.status === 'complete' || d.feedCount > 0);
      const measuredDays = complete.filter((d) => d.measuredFeedCount > 0);
      const totalMl = slice.reduce((s, d) => s + (d.totalMl || 0), 0);
      const totalFeeds = slice.reduce((s, d) => s + (d.feedCount || 0), 0);
      const avgDailyMl = measuredDays.length > 0 ? Math.round(totalMl / measuredDays.length) : null;
      chunks.push({
        label: `${formatLocalizedShortDate(locale, slice[0].dayKey)} – ${formatLocalizedShortDate(locale, slice[slice.length - 1].dayKey)}`,
        daysWithData: complete.length,
        totalDays: slice.length,
        totalFeeds,
        avgDailyMl,
        avgDailyMlPerKg:
          avgDailyMl !== null && report.latestWeight?.weightKg
            ? Math.round((avgDailyMl / report.latestWeight.weightKg) * 10) / 10
            : null,
      });
    }
    return chunks;
  }, [dailySeries, periodDays, locale, report.latestWeight]);

  // Filter timeline to selected period
  const periodTimeline = useMemo(() => {
    const startKey = activeTrend.startDayKey;
    return (report.timeline || []).filter((item: any) => item.dayKey >= startKey).slice(0, 40);
  }, [report.timeline, activeTrend.startDayKey]);

  const maxChartVal = useMemo(() => {
    const vals = dailySeries.map((d) => (effectiveMetric === 'mlPerKg' ? d.mlPerKg || 0 : d.totalMl || 0));
    return Math.max(1, ...vals);
  }, [dailySeries, effectiveMetric]);

  const statusLabel = (status: string) => {
    if (status === 'observed' || status === 'complete') return t('ni_status_observed');
    if (status === 'partial_today') return t('ni_status_partial_today');
    if (status === 'limited' || status === 'sparse') return t('ni_status_limited');
    if (status === 'pre_birth') return t('ni_status_pre_birth');
    return t('ni_status_missing');
  };

  const formatIntakeDisplay = (summary: any) => {
    if (!summary || summary.intakeState === 'missing' || summary.intakeState === 'pre_birth') {
      return t('ni_no_records_short');
    }
    if (summary.intakeState === 'unmeasured_only') {
      return t('ni_unmeasured_short');
    }
    if (summary.intakeState === 'observed_zero') {
      return `0 ml (${t('ni_observed_zero_short')})`;
    }
    return `${summary.totalMl} ml`;
  };

  const categoryLabel = (cat: string) => {
    if (cat === 'observed_measurement') return t('ni_cat_observed');
    if (cat === 'data_quality') return t('ni_cat_quality');
    return t('ni_cat_trend');
  };

  const confidenceLabel = (conf: string) => {
    if (conf === 'high') return t('ni_conf_high');
    if (conf === 'low') return t('ni_conf_low');
    return t('ni_conf_medium');
  };

  const r24 = report.rolling24h;
  const cal = report.calendarToday;

  return (
    <div className="ni-root" data-testid="nutrition-dashboard">
      {/* Header & Baby Context */}
      <header className="page-head">
        <div>
          <h1 className="page-title">{t('ni_title')}</h1>
          <p className="page-sub">
            {baby.name} · {t('ni_sub')}
          </p>
        </div>
        <div className="ni-head-actions">
          <button type="button" className="btn ghost" onClick={onLogFeed}>
            + {t('nav_quick')}
          </button>
          <button type="button" className="btn ghost" onClick={onLogGrowth}>
            {t('ni_log_weight_cta')}
          </button>
        </div>
      </header>

      {/* Age (Chronological + Corrected if preterm) & Timezone Context Strip */}
      <div className="ni-context-strip" role="region" aria-label={t('ni_title')}>
        <span className="ni-chip">
          <strong>{t('ni_age_chron')}:</strong> {fmtDaysAge(report.age?.chronologicalAgeDays, locale)}
        </span>
        {report.age?.correctedAgeApplicable && (
          <span className="ni-chip ni-chip-accent" data-testid="corrected-age-badge">
            <strong>{t('ni_age_corr')}:</strong> {fmtDaysAge(report.age.correctedAgeDays, locale)} ({t('ni_preterm_badge')}{' '}
            {report.age.gestationWeeks}w{report.age.gestationDaysRemainder ? `+${report.age.gestationDaysRemainder}` : ''})
          </span>
        )}
        <span className="ni-chip">
          <strong>{t('ni_tz_label')}:</strong> {report.timezone}
        </span>
      </div>

      {/* SECTION A: OBSERVED MEASUREMENTS — Rolling 24h vs Calendar Day */}
      <div className="ni-section-divider">
        <span className="ni-section-badge ni-badge-measured">{t('ni_cat_observed')}</span>
      </div>

      <section className="ni-grid-2" aria-label={t('ni_rolling_24h')}>
        {/* Rolling 24h Card */}
        <article className="card ni-kpi-card" data-testid="rolling-24h-card">
          <div className="card-head">
            <h2 className="card-title">{t('ni_rolling_24h')}</h2>
            <span className="ni-pill">24 h</span>
          </div>
          <div className="ni-big-row">
            <div>
              <div className="ni-big-num">
                {formatIntakeDisplay(r24)}
              </div>
              <div className="muted" style={{ fontSize: 13 }}>
                {r24.feedCount} {t('ni_feeds_unit')}
                {r24.mlPerKg !== null ? ` · ${r24.mlPerKg} ${t('ni_ml_per_kg')}` : ` · ${t('ni_no_weight_short')}`}
              </div>
            </div>
          </div>
          <div className="ni-mini-stats">
            <div>
              <span className="muted">{t('ni_avg_vol')}</span>
              <strong>{r24.avgVolumeMl !== null ? `${r24.avgVolumeMl} ml` : '—'}</strong>
            </div>
            <div>
              <span className="muted">{t('ni_avg_interval')}</span>
              <strong>{r24.avgIntervalMin !== null ? formatDuration(r24.avgIntervalMin) : '—'}</strong>
            </div>
          </div>
          {r24.hasUnmeasuredFeeds && (
            <p className="ni-note-chip">
              {r24.unmeasuredFeedCount} {t('ni_unmeasured_badge')}
              {r24.breastfeedMinutes > 0 ? ` · ${t('ni_breast_mins')} ${r24.breastfeedMinutes} min` : ''}
            </p>
          )}
        </article>

        {/* Calendar Today Card */}
        <article className="card ni-kpi-card" data-testid="calendar-today-card">
          <div className="card-head">
            <h2 className="card-title">{t('ni_calendar_today')}</h2>
            <span className="ni-pill">
              {cal.elapsedHours}h / {cal.dayDurationHours}h{cal.isPartialDay ? ` · ${t('ni_partial_day')}` : ''}
            </span>
          </div>
          <div className="ni-big-row">
            <div>
              <div className="ni-big-num">
                {formatIntakeDisplay(cal)}
              </div>
              <div className="muted" style={{ fontSize: 13 }}>
                {cal.feedCount} {t('ni_feeds_unit')}
                {cal.mlPerKg !== null ? ` · ${cal.mlPerKg} ${t('ni_ml_per_kg')}` : ` · ${t('ni_no_weight_short')}`}
              </div>
            </div>
          </div>
          <div className="ni-mini-stats">
            <div>
              <span className="muted">{t('ni_avg_vol')}</span>
              <strong>{cal.avgVolumeMl !== null ? `${cal.avgVolumeMl} ml` : '—'}</strong>
            </div>
            <div>
              <span className="muted">{t('ni_avg_interval')}</span>
              <strong>{cal.avgIntervalMin !== null ? formatDuration(cal.avgIntervalMin) : '—'}</strong>
            </div>
          </div>
          {cal.hasUnmeasuredFeeds && (
            <p className="ni-note-chip">
              {cal.unmeasuredFeedCount} {t('ni_unmeasured_badge')}
              {cal.breastfeedMinutes > 0 ? ` · ${t('ni_breast_mins')} ${cal.breastfeedMinutes} min` : ''}
            </p>
          )}
        </article>
      </section>

      {/* SECTION B: STATISTICAL TRENDS & INTERACTIVE CHART */}
      <section className="card">
        <div className="ni-toolbar">
          <div>
            <h2 className="card-title">{t('ni_chart_title')}</h2>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: 13 }}>
              {t('ni_measured_only')} · {activeTrend.observedDaysCount ?? activeTrend.completeDaysCount} {t('ni_observed_days')}
              {activeTrend.missingDaysCount > 0 ? ` · ${activeTrend.missingDaysCount} ${t('ni_missing_days')}` : ''}
              {activeTrend.preBirthDaysCount > 0 ? ` · ${activeTrend.preBirthDaysCount} ${t('ni_status_pre_birth').toLowerCase()}` : ''}
            </p>
            {activeTrend.incompleteObservationPeriod && (
              <p className="ni-note-chip" style={{ marginTop: 6 }} data-testid="incomplete-period-notice">
                {t('ni_incomplete_period_notice')}
              </p>
            )}
          </div>
          <div className="ni-controls">
            <div className="ni-seg" role="group" aria-label={t('ni_period_label')}>
              {([3, 7, 14, 30] as PeriodDays[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`ni-seg-btn ${periodDays === d ? 'active' : ''}`}
                  aria-pressed={periodDays === d}
                  onClick={() => {
                    setPeriodDays(d);
                    setSelectedDayKey(null);
                  }}
                >
                  {d}d
                </button>
              ))}
            </div>
            <div className="ni-seg" role="group" aria-label={t('ni_chart_title')}>
              <button
                type="button"
                className={`ni-seg-btn ${effectiveMetric === 'ml' ? 'active' : ''}`}
                aria-pressed={effectiveMetric === 'ml'}
                onClick={() => setChartMetric('ml')}
              >
                ml
              </button>
              <button
                type="button"
                className={`ni-seg-btn ${effectiveMetric === 'mlPerKg' ? 'active' : ''}`}
                aria-pressed={effectiveMetric === 'mlPerKg'}
                disabled={!canShowMlPerKg}
                onClick={() => setChartMetric('mlPerKg')}
              >
                ml/kg
              </button>
            </div>
          </div>
        </div>

        {/* Trend KPI strip */}
        <div className="ni-trend-kpis">
          <div className="ni-stat-box">
            <span className="muted">{t('ni_avg_daily')}</span>
            <strong>{activeTrend.avgDailyMl !== null ? `${activeTrend.avgDailyMl} ml` : '—'}</strong>
          </div>
          <div className="ni-stat-box">
            <span className="muted">{t('ni_ml_per_kg')}</span>
            <strong>{activeTrend.avgDailyMlPerKg !== null ? `${activeTrend.avgDailyMlPerKg}` : '—'}</strong>
          </div>
          <div className="ni-stat-box">
            <span className="muted">{t('ni_avg_feeds_day')}</span>
            <strong>{activeTrend.avgDailyFeeds !== null ? `${activeTrend.avgDailyFeeds}` : '—'}</strong>
          </div>
          <div className="ni-stat-box">
            <span className="muted">{t('ni_avg_interval')}</span>
            <strong>{activeTrend.avgIntervalMin !== null ? formatDuration(activeTrend.avgIntervalMin) : '—'}</strong>
          </div>
        </div>

        {/* Interactive Bar Chart */}
        <div
          className={`ni-chart-bars ${periodDays >= 14 ? 'compact' : ''}`}
          role="group"
          aria-label={t('ni_chart_title')}
        >
          {dailySeries.map((d) => {
            const val = effectiveMetric === 'mlPerKg' ? d.mlPerKg : d.totalMl;
            const hasNumeric = typeof val === 'number' && val > 0;
            const pct = hasNumeric ? Math.max(8, Math.round((val / maxChartVal) * 100)) : 4;
            const isSel = inspectedDay?.dayKey === d.dayKey;
            const shortLbl = formatLocalizedShortDate(locale, d.dayKey).split(' ')[0];
            const ariaDesc =
              d.intakeState === 'pre_birth'
                ? `${d.dayKey}: ${t('ni_status_pre_birth')}`
                : d.intakeState === 'missing'
                  ? `${d.dayKey}: ${t('ni_status_missing')}`
                  : d.intakeState === 'unmeasured_only'
                    ? `${d.dayKey}: ${t('ni_unmeasured_short')} (${d.feedCount} ${t('ni_feeds_unit')})`
                    : d.intakeState === 'observed_zero'
                      ? `${d.dayKey}: 0 ml (${t('ni_observed_zero_short')})`
                      : `${d.dayKey}: ${val != null ? val : '—'} ${effectiveMetric === 'mlPerKg' ? 'ml/kg' : 'ml'}`;
            const topLabel =
              hasNumeric
                ? String(Math.round(val))
                : d.intakeState === 'observed_zero'
                  ? '0'
                  : d.intakeState === 'unmeasured_only'
                    ? '~'
                    : '·';
            return (
              <button
                key={d.dayKey}
                type="button"
                className={`ni-bar-col ${isSel ? 'selected' : ''} status-${d.status}`}
                onClick={() => setSelectedDayKey(d.dayKey)}
                title={ariaDesc}
                aria-pressed={isSel}
              >
                {periodDays <= 14 && (
                  <span className="ni-bar-val">{topLabel}</span>
                )}
                <span className="ni-bar-track">
                  <span className="ni-bar-fill" style={{ height: `${pct}%` }} />
                </span>
                <span className="ni-bar-lbl">{shortLbl}</span>
              </button>
            );
          })}
        </div>

        {/* Selected Day Inspector */}
        {inspectedDay && (
          <div className="ni-day-inspector" data-testid="day-inspector">
            <div>
              <strong>{formatLocalizedShortDate(locale, inspectedDay.dayKey)}</strong>{' '}
              <span className="ni-pill">{statusLabel(inspectedDay.status)}</span>
            </div>
            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
              {inspectedDay.feedCount} {t('ni_feeds_unit')}
              {inspectedDay.measuredFeedCount > 0 ? ` · ${inspectedDay.totalMl} ml` : ''}
              {inspectedDay.mlPerKg !== null ? ` (${inspectedDay.mlPerKg} ml/kg)` : ''}
              {inspectedDay.unmeasuredFeedCount > 0
                ? ` · +${inspectedDay.unmeasuredFeedCount} ${t('ni_unmeasured_badge')}`
                : ''}
              {inspectedDay.feedCount > 0
                ? ` · ${t('ni_day_label')} ${inspectedDay.dayFeeds} / ${t('ni_night_label')} ${inspectedDay.nightFeeds}`
                : ''}
            </div>
          </div>
        )}
      </section>

      {/* Day/Night Distribution & Method Breakdown */}
      <section className="ni-grid-2">
        <article className="card">
          <div className="card-head">
            <h2 className="card-title">{t('ni_day_night_title')}</h2>
            <span className="muted" style={{ fontSize: 12 }}>
              {report.dayBoundary.dayStartHour}:00–{report.dayBoundary.nightStartHour}:00
            </span>
          </div>
          {activeTrend.feedCount > 0 ? (
            <>
              <div className="ni-split-bar" role="img" aria-label={`${t('ni_day_label')} ${activeTrend.daySharePct}%, ${t('ni_night_label')} ${activeTrend.nightSharePct}%`}>
                <div className="ni-split-day" style={{ width: `${activeTrend.daySharePct}%` }} />
                <div className="ni-split-night" style={{ width: `${activeTrend.nightSharePct}%` }} />
              </div>
              <div className="ni-split-legend">
                <span>
                  <strong>{t('ni_day_label')}:</strong> {activeTrend.daySharePct}% ({activeTrend.dayFeeds} {t('ni_feeds_unit')}
                  {activeTrend.dayMl > 0 ? ` · ${activeTrend.dayMl} ml` : ''})
                </span>
                <span>
                  <strong>{t('ni_night_label')}:</strong> {activeTrend.nightSharePct}% ({activeTrend.nightFeeds} {t('ni_feeds_unit')}
                  {activeTrend.nightMl > 0 ? ` · ${activeTrend.nightMl} ml` : ''})
                </span>
              </div>
            </>
          ) : (
            <p className="muted" style={{ margin: 0 }}>{t('ni_timeline_empty')}</p>
          )}
        </article>

        <article className="card">
          <div className="card-head">
            <h2 className="card-title">{t('ni_methods_title')}</h2>
            <span className="muted" style={{ fontSize: 12 }}>{periodDays}d</span>
          </div>
          <ul className="ni-method-list">
            {(['formula', 'expressed', 'breast', 'mixed'] as const).map((m) => {
              const info = activeTrend.byMethod?.[m];
              if (!info || info.count === 0) return null;
              return (
                <li key={m} className="ni-method-row">
                  <span><strong>{methodLabel(m)}</strong></span>
                  <span className="muted">
                    {info.count} {t('ni_feeds_unit')}
                    {info.ml > 0 ? ` · ${info.ml} ml` : ''}
                    {info.minutes > 0 ? ` · ${info.minutes} min` : ''}
                    {info.unmeasuredCount > 0 && info.ml === 0 ? ` · ${t('ni_unmeasured_label')}` : ''}
                  </span>
                </li>
              );
            })}
            {activeTrend.feedCount === 0 && (
              <li className="muted">{t('ni_timeline_empty')}</li>
            )}
          </ul>
        </article>
      </section>

      {/* SECTION C: EXPLAINABLE LOCAL INSIGHTS */}
      <section className="card" data-testid="nutrition-insights">
        <div className="card-head">
          <div>
            <h2 className="card-title">{t('ni_insights_title')}</h2>
            <p className="muted" style={{ margin: '2px 0 0', fontSize: 13 }}>{t('ni_insights_sub')}</p>
          </div>
        </div>
        {insights.length > 0 ? (
          <div className="ni-insights-list">
            {insights.map((ins: any) => (
              <article key={ins.id} className="ni-insight-item">
                <div className="ni-insight-meta">
                  <span className={`ni-pill ni-cat-${ins.category}`}>{categoryLabel(ins.category)}</span>
                  <span className="ni-pill">{confidenceLabel(ins.confidence)}</span>
                </div>
                <h3 className="ni-insight-title">{ins.title}</h3>
                <p className="ni-insight-body">{ins.explanation}</p>
                <details className="ni-details">
                  <summary>{t('ni_why_insight')}</summary>
                  <div className="ni-details-body">
                    <div><strong>{t('ni_window')}:</strong> {ins.basedOn?.window || `${periodDays}d`}</div>
                    <div><strong>{t('ni_records_used')}:</strong> {(ins.basedOn?.recordIds || []).length}</div>
                    {ins.evidence?.[0]?.detail && <div>{ins.evidence[0].detail}</div>}
                  </div>
                </details>
              </article>
            ))}
          </div>
        ) : (
          <p className="muted" style={{ margin: 0 }}>{t('ni_timeline_empty')}</p>
        )}
      </section>

      {/* SECTION D: WEIGHT-ADJUSTED ANALYTICS & HISTORICAL CORRELATION + WHO GROWTH */}
      <section className="card" data-testid="weight-analytics-card">
        <div className="card-head">
          <h2 className="card-title">{t('ni_weight_title')}</h2>
          <button type="button" className="btn ghost" onClick={onLogGrowth}>
            {t('ni_growth_add')}
          </button>
        </div>

        {report.latestWeight ? (
          <>
            <p style={{ margin: '0 0 6px' }}>
              <strong>{t('ni_latest_weight')}:</strong> {report.latestWeight.weightKg.toFixed(2)} kg ({formatLocalizedShortDate(locale, report.latestWeight.dayKey)})
              {latestGrowth?.length_cm ? ` · ${latestGrowth.length_cm} cm` : ''}
              {latestGrowth?.head_cm ? ` · ${t('ni_hc_short')} ${latestGrowth.head_cm} cm` : ''}
              {whoPercentile !== null ? ` · ${t('ni_who_percentile')} P${whoPercentile}` : ''}
            </p>
            {report.latestWeight.isStale && (
              <p className="ni-warn-note">{t('ni_weight_stale_warn')}</p>
            )}
            {report.weightCorrelation.hasEnoughWeightPoints && (
              <div className="ni-corr-block">
                <div className="ni-corr-head">
                  <strong>{t('ni_weight_corr_title')}</strong>
                  {report.weightCorrelation.overallWeightGainGPerDay !== null && (
                    <span className="ni-pill">
                      {t('ni_weight_gain')}: {report.weightCorrelation.overallWeightGainGPerDay} g/d
                    </span>
                  )}
                </div>
                <ul className="timeline">
                  {report.weightCorrelation.pairs.slice().reverse().slice(0, 6).map((p: any) => (
                    <li key={p.weightId} className="timeline-item">
                      <span className="timeline-title">
                        {formatLocalizedShortDate(locale, p.dayKey)} · {p.weightKg.toFixed(2)} kg
                      </span>
                      <span className="timeline-meta">
                        {p.avgDailyMl7d !== null
                          ? `${t('ni_7d_avg')} ${p.avgDailyMl7d} ml (${p.avgMlPerKg7d} ml/kg)`
                          : t('ni_no_records_short')}
                        {p.gainGPerDaySincePrev !== null ? ` · ${p.gainGPerDaySincePrev > 0 ? '+' : ''}${p.gainGPerDaySincePrev} g/d` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="muted" style={{ margin: '8px 0 0', fontSize: 12 }}>
                  {t('ni_weight_corr_note')}
                </p>
              </div>
            )}
            <p className="muted" style={{ margin: '8px 0 0', fontSize: 12 }}>
              {t('who_disclaimer')}
            </p>
          </>
        ) : (
          <p className="muted" style={{ margin: 0 }}>{t('ni_weight_missing_help')}</p>
        )}
      </section>

      {/* SECTION E: DAILY & WEEKLY SUMMARIES + FEEDING TIMELINE */}
      <section className="ni-grid-2">
        <article className="card">
          <div className="card-head">
            <h2 className="card-title">{t('ni_summaries_title')}</h2>
            <span className="muted" style={{ fontSize: 12 }}>{periodDays}d</span>
          </div>
          {weeklyRollups.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div className="muted" style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
                {t('ni_weekly_rollup')}
              </div>
              <ul className="timeline">
                {weeklyRollups.map((w, idx) => (
                  <li key={idx} className="timeline-item">
                    <span className="timeline-title">{w.label}</span>
                    <span className="timeline-meta">
                      {w.totalFeeds} {t('ni_feeds_unit')}
                      {w.avgDailyMl !== null ? ` · ${w.avgDailyMl} ml/d` : ''}
                      {w.avgDailyMlPerKg !== null ? ` (${w.avgDailyMlPerKg} ml/kg)` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <ul className="timeline">
            {dailySeries.slice().reverse().slice(0, 10).map((d) => (
              <li key={d.dayKey} className="timeline-item">
                <span className="timeline-title">
                  {formatLocalizedShortDate(locale, d.dayKey)}
                  {d.status !== 'complete' ? ` · ${statusLabel(d.status)}` : ''}
                </span>
                <span className="timeline-meta">
                  {d.feedCount} {t('ni_feeds_unit')}
                  {d.measuredFeedCount > 0 ? ` · ${d.totalMl} ml` : ''}
                  {d.mlPerKg !== null ? ` (${d.mlPerKg} ml/kg)` : ''}
                </span>
              </li>
            ))}
          </ul>
        </article>

        <article className="card" data-testid="feeding-timeline">
          <div className="card-head">
            <h2 className="card-title">{t('ni_timeline_title')}</h2>
            <span className="muted" style={{ fontSize: 12 }}>{periodTimeline.length}</span>
          </div>
          {periodTimeline.length > 0 ? (
            <ul className="timeline ni-timeline-scroll" tabIndex={0}>
              {periodTimeline.map((item: any) => (
                <li key={item.id} className="timeline-item">
                  <span className="timeline-title">
                    {formatLocalizedShortDate(locale, item.dayKey)} {item.localTime}{' '}
                    <span className="ni-pill">{item.isNight ? t('ni_night_label') : t('ni_day_label')}</span>
                  </span>
                  <span className="timeline-meta">
                    {methodLabel(item.method)} ·{' '}
                    {item.ml !== null
                      ? `${item.ml} ml`
                      : item.minutes
                        ? `${item.minutes} min (${t('ni_unmeasured_label')})`
                        : t('ni_unmeasured_label')}
                    {item.intervalFromPrevMin !== null
                      ? ` · ${formatDuration(item.intervalFromPrevMin)} ${t('ni_interval_prev')}`
                      : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted" style={{ margin: 0 }}>{t('ni_timeline_empty')}</p>
          )}
        </article>
      </section>

      {/* SECTION F: CLINICAL & EDUCATIONAL REFERENCES (STRICTLY SEPARATED FROM MEASUREMENTS) */}
      <div className="ni-section-divider">
        <span className="ni-section-badge ni-badge-reference">{t('ni_cat_reference')}</span>
      </div>

      <section className="card ni-refs-card" data-testid="clinical-references">
        <div className="card-head">
          <h2 className="card-title">{t('ni_refs_title')}</h2>
          <span className="ni-pill">{t('ni_refs_badge')}</span>
        </div>
        <p className="ni-safety-notice">{safetyNotice}</p>

        <div className="ni-refs-list">
          {references.map((ref: any) => (
            <details key={ref.id} className="ni-ref-item">
              <summary className="ni-ref-summary">
                <strong>{ref.organization}</strong> — {ref.title}
              </summary>
              <div className="ni-ref-body">
                <p style={{ margin: '6px 0' }}>{ref.summary}</p>
                {Array.isArray(ref.educationalPoints) && ref.educationalPoints.length > 0 && (
                  <ul className="ni-ref-points">
                    {ref.educationalPoints.map((pt: string, idx: number) => (
                      <li key={idx}>{pt}</li>
                    ))}
                  </ul>
                )}
                <div className="ni-ref-meta">
                  <div><strong>{t('ni_refs_population')}:</strong> {ref.population}</div>
                  <div><strong>{t('ni_refs_published')}:</strong> {ref.publicationDate}</div>
                  <div><strong>{t('ni_refs_limitations')}:</strong> {ref.limitations}</div>
                  <div>
                    <a href={ref.url} target="_blank" rel="noopener noreferrer">
                      {t('ni_refs_source')} ↗
                    </a>
                  </div>
                </div>
              </div>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
};
