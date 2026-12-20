import React, { useMemo, useState } from 'react';
import IntegratedIntelligence from '@v44/intelligence/integratedIntelligence.js';
import MilestonesRegistry from '@v44/intelligence/milestonesRegistry.js';
import type { BabyProfile, CareRecordItem } from '../types';
import { formatDuration } from '../lib/nurtureHelpers';
import { formatLocalizedShortDate, translate, type Locale } from '../lib/i18n';
import { NutritionDashboard } from './NutritionDashboard';

type SubTab = 'nutrition' | 'overview' | 'growth' | 'sleep_care' | 'milestones';
type GrowthMetric = 'weight' | 'length' | 'head';
type PeriodDays = 3 | 7 | 14 | 30;

interface GrowthDevelopmentHubProps {
  baby: BabyProfile;
  records: CareRecordItem[];
  latestGrowth: CareRecordItem | null;
  whoPercentile: number | null;
  activeSleepStartIso: string | null;
  locale: Locale;
  onLogGrowth: () => void;
  onLogFeed: () => void;
  onLogMilestoneObservation: (milestoneId: string, note: string) => Promise<void>;
}

const WhoGrowthChart: React.FC<{
  curve: any;
  points: any[];
  metric: GrowthMetric;
  locale: Locale;
}> = ({ curve, points, metric, locale }) => {
  const t = (k: string) => translate(locale, k);
  if (!curve || !curve.points || curve.points.length < 2) {
    return <p className="muted" style={{ margin: '8px 0 0' }}>{t('gd_who_no_sex')}</p>;
  }

  const W = 560;
  const H = 220;
  const padL = 42;
  const padR = 16;
  const padT = 14;
  const padB = 26;

  const curvePts: any[] = curve.points;
  const minX = curve.minAgeDays;
  const maxX = Math.max(curve.maxAgeDays, minX + 14);
  const allVals = [
    ...curvePts.flatMap((p) => [p.p3, p.p97]),
    ...points.map((p) => p.value),
  ].filter((v) => typeof v === 'number' && Number.isFinite(v));

  const rawMinY = Math.min(...allVals);
  const rawMaxY = Math.max(...allVals);
  const spanY = Math.max(1, rawMaxY - rawMinY);
  const minY = rawMinY - spanY * 0.08;
  const maxY = rawMaxY + spanY * 0.08;

  const sx = (d: number) => padL + ((d - minX) / (maxX - minX)) * (W - padL - padR);
  const sy = (v: number) => H - padB - ((v - minY) / (maxY - minY)) * (H - padT - padB);

  const linePath = (key: string) =>
    curvePts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.ageDays).toFixed(1)},${sy(p[key]).toFixed(1)}`)
      .join(' ');

  const bandPath = (lowKey: string, highKey: string) => {
    const top = curvePts.map((p, i) => `${i === 0 ? 'M' : 'L'}${sx(p.ageDays).toFixed(1)},${sy(p[highKey]).toFixed(1)}`).join(' ');
    const bot = [...curvePts].reverse().map((p) => `L${sx(p.ageDays).toFixed(1)},${sy(p[lowKey]).toFixed(1)}`).join(' ');
    return `${top} ${bot} Z`;
  };

  const validMeasured = points.filter((p) => {
    const d = p.ageBasis === 'corrected' ? p.correctedAgeDays : p.chronologicalAgeDays;
    return typeof d === 'number' && d >= minX && d <= maxX;
  });

  const measuredPath = validMeasured
    .map((p, i) => {
      const d = p.ageBasis === 'corrected' ? p.correctedAgeDays : p.chronologicalAgeDays;
      return `${i === 0 ? 'M' : 'L'}${sx(d).toFixed(1)},${sy(p.value).toFixed(1)}`;
    })
    .join(' ');

  const fmtY = (v: number) => (metric === 'weight' ? `${(v / 1000).toFixed(1)}` : `${v.toFixed(0)}`);

  return (
    <div className="gd-svg-wrap">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="gd-who-svg"
        role="img"
        aria-label={`${t('gd_growth_title')} - ${metric}`}
      >
        {/* Y-axis grid */}
        {[0, 0.5, 1].map((frac, idx) => {
          const v = minY + (maxY - minY) * frac;
          const y = sy(v);
          return (
            <g key={idx}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--border)" strokeDasharray="3 3" />
              <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="var(--muted)">
                {fmtY(v)}
              </text>
            </g>
          );
        })}

        {/* WHO Reference Bands: P3–P97 and P15–P85 */}
        <path d={bandPath('p3', 'p97')} fill="var(--accent)" opacity="0.09" />
        <path d={bandPath('p15', 'p85')} fill="var(--accent)" opacity="0.14" />
        <path d={linePath('p50')} fill="none" stroke="var(--accent)" strokeWidth="1.5" strokeDasharray="4 3" />
        <path d={linePath('p3')} fill="none" stroke="var(--muted)" strokeWidth="1" opacity="0.45" />
        <path d={linePath('p97')} fill="none" stroke="var(--muted)" strokeWidth="1" opacity="0.45" />

        {/* Baby's recorded measurements */}
        {validMeasured.length >= 2 && (
          <path d={measuredPath} fill="none" stroke="var(--warm)" strokeWidth="2.4" />
        )}
        {validMeasured.map((p) => {
          const d = p.ageBasis === 'corrected' ? p.correctedAgeDays : p.chronologicalAgeDays;
          return (
            <circle
              key={p.id}
              cx={sx(d)}
              cy={sy(p.value)}
              r="4.5"
              fill="var(--warm)"
              stroke="var(--surface)"
              strokeWidth="1.5"
            >
              <title>
                {`${p.at.slice(0, 10)}: ${metric === 'weight' ? `${(p.value / 1000).toFixed(2)} kg` : `${p.value} cm`}${p.who?.percentile != null ? ` (P${Math.round(p.who.percentile)})` : ''}`}
              </title>
            </circle>
          );
        })}

        {/* X-axis age labels (days) */}
        {[minX, Math.round((minX + maxX) / 2), maxX].map((d, idx) => (
          <text key={idx} x={sx(d)} y={H - 6} textAnchor="middle" fontSize="10" fill="var(--muted)">
            {`${Math.round(d)}d`}
          </text>
        ))}
      </svg>
      <div className="gd-chart-legend">
        <span><i className="gd-dot gd-dot-measured" /> {t('ni_cat_observed')}</span>
        <span><i className="gd-dot gd-dot-who" /> WHO P3–P97 (P50 dashed)</span>
      </div>
    </div>
  );
};

export const GrowthDevelopmentHub: React.FC<GrowthDevelopmentHubProps> = ({
  baby,
  records,
  latestGrowth,
  whoPercentile,
  activeSleepStartIso,
  locale,
  onLogGrowth,
  onLogFeed,
  onLogMilestoneObservation,
}) => {
  const t = (k: string) => translate(locale, k);
  const [subTab, setSubTab] = useState<SubTab>('nutrition');
  const [growthMetric, setGrowthMetric] = useState<GrowthMetric>('weight');
  const [sleepPeriod, setSleepPeriod] = useState<PeriodDays>(7);
  const [msStage, setMsStage] = useState<number | null>(null);
  const [msCategory, setMsCategory] = useState<string>('all');
  const [editingMilestoneId, setEditingMilestoneId] = useState<string | null>(null);
  const [milestoneNote, setMilestoneNote] = useState('');
  const [savingMs, setSavingMs] = useState(false);

  const unified = useMemo(() => {
    return IntegratedIntelligence.analyzeBaby({
      baby,
      records,
      locale,
      selectedDays: sleepPeriod,
      activeSleepStartIso,
    });
  }, [baby, records, locale, sleepPeriod, activeSleepStartIso]);

  const activeStage = msStage ?? unified.milestones.recommendedStageMonths;

  const filteredMilestones = useMemo(() => {
    return (unified.milestones.items || []).filter(
      (m: any) => m.stageMonths === activeStage && (msCategory === 'all' || m.category === msCategory)
    );
  }, [unified.milestones.items, activeStage, msCategory]);

  async function handleSaveMilestone(id: string) {
    setSavingMs(true);
    try {
      await onLogMilestoneObservation(id, milestoneNote);
      setEditingMilestoneId(null);
      setMilestoneNote('');
    } finally {
      setSavingMs(false);
    }
  }

  return (
    <div className="gd-hub" data-testid="intelligence-hub">
      {/* Sub-navigation pill bar */}
      <nav className="gd-subnav" aria-label={t('ui_sections')}>
        {(
          [
            ['nutrition', t('gd_tab_nutrition')],
            ['overview', t('gd_tab_overview')],
            ['growth', t('gd_tab_growth')],
            ['sleep_care', t('gd_tab_sleep_care')],
            ['milestones', t('gd_tab_milestones')],
          ] as [SubTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`gd-subnav-btn ${subTab === id ? 'active' : ''}`}
            aria-pressed={subTab === id}
            data-testid={`subtab-${id}`}
            onClick={() => setSubTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {/* 1. NUTRITION (V5.1 Dashboard preserved with P0 accuracy fixes) */}
      {subTab === 'nutrition' && (
        <NutritionDashboard
          baby={baby}
          records={records}
          latestGrowth={latestGrowth}
          whoPercentile={whoPercentile}
          locale={locale}
          onLogGrowth={onLogGrowth}
          onLogFeed={onLogFeed}
        />
      )}

      {/* 2. INTEGRATED OVERVIEW (P5) */}
      {subTab === 'overview' && (
        <div className="ni-root" data-testid="integrated-overview">
          <header className="page-head">
            <div>
              <h1 className="page-title">{t('gd_overview_title')}</h1>
              <p className="page-sub">{baby.name} · {t('gd_overview_sub')}</p>
            </div>
          </header>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">{t('gd_weekly_kpis')}</h2>
            </div>
            <div className="ni-trend-kpis">
              <div className="ni-stat-box">
                <span className="muted">{t('ni_avg_daily')}</span>
                <strong>{unified.weeklySummary.avgDailyMeasuredMl != null ? `${unified.weeklySummary.avgDailyMeasuredMl} ml` : '—'}</strong>
              </div>
              <div className="ni-stat-box">
                <span className="muted">{t('gd_sleep_title')}</span>
                <strong>{unified.weeklySummary.avgDailySleepMin != null ? formatDuration(unified.weeklySummary.avgDailySleepMin) : '—'}</strong>
              </div>
              <div className="ni-stat-box">
                <span className="muted">{t('gd_diaper_wet')} / {t('gd_diaper_dirty')}</span>
                <strong>
                  {unified.weeklySummary.avgDailyWetDiapers != null
                    ? `${unified.weeklySummary.avgDailyWetDiapers} / ${unified.weeklySummary.avgDailyDirtyDiapers}`
                    : '—'}
                </strong>
              </div>
              <div className="ni-stat-box">
                <span className="muted">{t('ni_latest_weight')}</span>
                <strong>{unified.weeklySummary.latestWeightG != null ? `${(unified.weeklySummary.latestWeightG / 1000).toFixed(2)} kg` : '—'}</strong>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">{t('ni_insights_title')}</h2>
              <span className="ni-pill">{unified.insights.length}</span>
            </div>
            <div className="ni-insights-list">
              {unified.insights.map((ins: any) => (
                <article key={ins.id} className="ni-insight-item">
                  <div className="ni-insight-meta">
                    <span className="ni-pill">{ins.moduleId}</span>
                    <span className="ni-pill">{ins.confidence}</span>
                  </div>
                  <h3 className="ni-insight-title">{ins.title}</h3>
                  <p className="ni-insight-body">{ins.explanation}</p>
                  <details className="ni-details">
                    <summary>{t('ni_why_insight')}</summary>
                    <div className="ni-details-body">
                      <div><strong>{t('ni_window')}:</strong> {ins.basedOn?.window || '7d'}</div>
                      <div><strong>{t('ni_records_used')}:</strong> {(ins.basedOn?.recordIds || []).length}</div>
                    </div>
                  </details>
                </article>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">{t('gd_daily_table')}</h2>
            </div>
            <ul className="timeline">
              {unified.dailySummary7d.slice().reverse().map((d: any) => (
                <li key={d.dayKey} className="timeline-item">
                  <span className="timeline-title">{formatLocalizedShortDate(locale, d.dayKey)}</span>
                  <span className="timeline-meta">
                    {d.isPreBirth
                      ? t('ni_status_pre_birth')
                      : `${d.feeds} ${t('ni_feeds_unit')}${d.measuredMl != null ? ` (${d.measuredMl} ml)` : ''} · ${d.sleepMin != null ? formatDuration(d.sleepMin) : '—'} · ${d.wetDiapers}W/${d.dirtyDiapers}D`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* 3. GROWTH INTELLIGENCE (WHO, P1) */}
      {subTab === 'growth' && (
        <div className="ni-root" data-testid="growth-dashboard">
          <header className="page-head">
            <div>
              <h1 className="page-title">{t('gd_growth_title')}</h1>
              <p className="page-sub">{baby.name} · {unified.growth.whoReferenceSource.title}</p>
            </div>
            <button type="button" className="btn ghost" onClick={onLogGrowth}>
              {t('ni_growth_add')}
            </button>
          </header>

          {unified.growth.dataQuality.pretermUsesCorrectedAge && (
            <div className="ni-context-strip">
              <span className="ni-chip ni-chip-accent">
                <strong>{t('ni_age_corr')}:</strong> {unified.growth.age.correctedAgeDays}d ({t('ni_preterm_badge')})
              </span>
            </div>
          )}

          <section className="card">
            <div className="ni-toolbar">
              <h2 className="card-title">{t(`gd_metric_${growthMetric}`)}</h2>
              <div className="ni-seg" role="group" aria-label={t('gd_growth_title')}>
                {(['weight', 'length', 'head'] as GrowthMetric[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`ni-seg-btn ${growthMetric === m ? 'active' : ''}`}
                    aria-pressed={growthMetric === m}
                    onClick={() => setGrowthMetric(m)}
                  >
                    {m === 'weight' ? 'kg' : m === 'length' ? 'cm' : t('ni_hc_short')}
                  </button>
                ))}
              </div>
            </div>
            <WhoGrowthChart
              curve={unified.growth.referenceCurves[growthMetric]}
              points={unified.growth.series[growthMetric]}
              metric={growthMetric}
              locale={locale}
            />
            <p className="muted" style={{ margin: '10px 0 0', fontSize: 12.5 }}>
              {t('gd_who_chart_note')}
            </p>
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">{t('gd_velocity_title')}</h2>
            </div>
            <div className="ni-trend-kpis">
              <div className="ni-stat-box">
                <span className="muted">{t('gd_velocity_weight')}</span>
                <strong>
                  {unified.growth.velocities.weight.latestRate != null
                    ? `${unified.growth.velocities.weight.latestRate} g/d`
                    : '—'}
                </strong>
                {unified.growth.velocities.weight.latestWeekly != null && (
                  <span className="muted">{unified.growth.velocities.weight.latestWeekly} g/wk</span>
                )}
              </div>
              <div className="ni-stat-box">
                <span className="muted">{t('gd_since_birth')}</span>
                <strong>
                  {unified.growth.weightChangeSinceBirth
                    ? `${unified.growth.weightChangeSinceBirth.deltaG >= 0 ? '+' : ''}${unified.growth.weightChangeSinceBirth.deltaG} g`
                    : '—'}
                </strong>
                {unified.growth.weightChangeSinceBirth && (
                  <span className="muted">{unified.growth.weightChangeSinceBirth.deltaPct}%</span>
                )}
              </div>
              <div className="ni-stat-box">
                <span className="muted">{t('gd_velocity_length')}</span>
                <strong>
                  {unified.growth.velocities.length.latestMonthly != null
                    ? `${unified.growth.velocities.length.latestMonthly} cm/m`
                    : '—'}
                </strong>
              </div>
              <div className="ni-stat-box">
                <span className="muted">{t('gd_velocity_head')}</span>
                <strong>
                  {unified.growth.velocities.head.latestMonthly != null
                    ? `${unified.growth.velocities.head.latestMonthly} cm/m`
                    : '—'}
                </strong>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2 className="card-title">{t('gd_measurements_history')}</h2>
              <span className="ni-pill">{unified.growth.timeline.length}</span>
            </div>
            {unified.growth.timeline.length > 0 ? (
              <ul className="timeline">
                {unified.growth.timeline.map((row: any) => (
                  <li key={row.id} className="timeline-item">
                    <span className="timeline-title">
                      {formatLocalizedShortDate(locale, row.at.slice(0, 10))}
                    </span>
                    <span className="timeline-meta">
                      {row.weight ? `${(row.weight.value / 1000).toFixed(2)} kg${row.weight.who?.percentile != null ? ` (P${Math.round(row.weight.who.percentile)}, z=${row.weight.who.z})` : ''}` : ''}
                      {row.length ? ` · ${row.length.value} cm${row.length.who?.percentile != null ? ` (P${Math.round(row.length.who.percentile)})` : ''}` : ''}
                      {row.head ? ` · ${t('ni_hc_short')} ${row.head.value} cm${row.head.who?.percentile != null ? ` (P${Math.round(row.head.who.percentile)})` : ''}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted" style={{ margin: 0 }}>{t('gd_no_measurements')}</p>
            )}
          </section>
        </div>
      )}

      {/* 4. SLEEP & DIAPER INTELLIGENCE (P2 & P3) */}
      {subTab === 'sleep_care' && (
        <div className="ni-root" data-testid="sleep-care-dashboard">
          <header className="page-head">
            <div>
              <h1 className="page-title">{t('gd_sleep_title')} &amp; {t('gd_diaper_title')}</h1>
              <p className="page-sub">{baby.name}</p>
            </div>
            <div className="ni-seg" role="group" aria-label={t('ni_period_label')}>
              {([3, 7, 14, 30] as PeriodDays[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`ni-seg-btn ${sleepPeriod === d ? 'active' : ''}`}
                  aria-pressed={sleepPeriod === d}
                  onClick={() => setSleepPeriod(d)}
                >
                  {d}d
                </button>
              ))}
            </div>
          </header>

          {/* Sleep Section */}
          <section className="ni-grid-2">
            <article className="card ni-kpi-card">
              <div className="card-head">
                <h2 className="card-title">{t('gd_sleep_24h')}</h2>
                <span className="ni-pill">24 h</span>
              </div>
              <div className="ni-big-num">
                {unified.sleep.rolling24h.totalMin != null ? formatDuration(unified.sleep.rolling24h.totalMin) : t('ni_no_records_short')}
              </div>
              <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>
                {unified.sleep.rolling24h.episodeCount} {t('gd_sleep_episodes')} · {t('ni_day_label')} {formatDuration(unified.sleep.rolling24h.dayMin || 0)} · {t('ni_night_label')} {formatDuration(unified.sleep.rolling24h.nightMin || 0)}
              </div>
              <div className="ni-mini-stats">
                <div>
                  <span className="muted">{t('gd_sleep_longest')}</span>
                  <strong>{formatDuration(unified.sleep.rolling24h.longestEpisodeMin || 0)}</strong>
                </div>
                <div>
                  <span className="muted">{t('gd_sleep_wake')}</span>
                  <strong>{unified.sleep.rolling24h.wakeWindows?.avgWakeMin != null ? formatDuration(unified.sleep.rolling24h.wakeWindows.avgWakeMin) : '—'}</strong>
                </div>
              </div>
              {unified.sleep.dataQuality.hasOngoing && (
                <p className="ni-note-chip">{t('gd_sleep_ongoing')}</p>
              )}
              {unified.sleep.dataQuality.overlapCount > 0 && (
                <p className="ni-note-chip">{t('gd_sleep_overlap_warn')}</p>
              )}
            </article>

            <article className="card ni-kpi-card">
              <div className="card-head">
                <h2 className="card-title">{t('gd_diaper_24h')}</h2>
                <span className="ni-pill">24 h</span>
              </div>
              <div className="ni-big-num">
                {unified.diapers.rolling24h.totalChanges > 0
                  ? `${unified.diapers.rolling24h.totalWet}W · ${unified.diapers.rolling24h.totalDirty}D`
                  : t('ni_no_records_short')}
              </div>
              <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>
                {t('gd_diaper_wet')}: {unified.diapers.rolling24h.wetOnly} · {t('gd_diaper_dirty')}: {unified.diapers.rolling24h.dirtyOnly} · {t('gd_diaper_mixed')}: {unified.diapers.rolling24h.mixedBoth}
              </div>
              <div className="ni-mini-stats">
                <div>
                  <span className="muted">{t('gd_diaper_today')}</span>
                  <strong>{unified.diapers.calendarToday.totalWet}W · {unified.diapers.calendarToday.totalDirty}D</strong>
                </div>
                <div>
                  <span className="muted">{t('ni_feeds_unit')} (24h)</span>
                  <strong>{unified.diapers.rolling24h.feedsInWindow}</strong>
                </div>
              </div>
            </article>
          </section>

          <section className="card">
            <p className="muted" style={{ margin: '0 0 6px', fontSize: 12.5 }}>{t('gd_sleep_safety')}</p>
            <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>{t('gd_diaper_safety')}</p>
          </section>
        </div>
      )}

      {/* 5. DEVELOPMENT MILESTONES (P4) */}
      {subTab === 'milestones' && (
        <div className="ni-root" data-testid="milestones-dashboard">
          <header className="page-head">
            <div>
              <h1 className="page-title">{t('gd_milestones_title')}</h1>
              <p className="page-sub">{baby.name} · {t('gd_milestones_sub')}</p>
            </div>
          </header>

          {unified.milestones.usesCorrectedAge && (
            <div className="ni-context-strip">
              <span className="ni-chip ni-chip-accent">
                <strong>{t('ni_age_corr')}:</strong> {unified.milestones.referenceAgeDays}d
              </span>
            </div>
          )}

          <p className="ni-safety-notice">{unified.milestones.safetyNotice}</p>

          <section className="card">
            <div className="ni-toolbar">
              <div className="ni-seg" role="group" aria-label={t('gd_stage_months')}>
                {unified.milestones.stages.map((st: number) => (
                  <button
                    key={st}
                    type="button"
                    className={`ni-seg-btn ${activeStage === st ? 'active' : ''}`}
                    aria-pressed={activeStage === st}
                    onClick={() => setMsStage(st)}
                  >
                    {st}m
                  </button>
                ))}
              </div>
              <div className="ni-seg" role="group" aria-label={t('ui_category')}>
                {(['all', 'motor', 'communication', 'social', 'cognitive'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`ni-seg-btn ${msCategory === cat ? 'active' : ''}`}
                    aria-pressed={msCategory === cat}
                    onClick={() => setMsCategory(cat)}
                  >
                    {t(`gd_cat_${cat}`)}
                  </button>
                ))}
              </div>
            </div>

            <div className="ni-insights-list">
              {filteredMilestones.map((m: any) => (
                <article key={m.id} className="ni-insight-item">
                  <div className="ni-insight-meta">
                    <span className="ni-pill ni-cat-observed_measurement">{t(`gd_cat_${m.category}`)}</span>
                    <span className="ni-pill">{m.source.organization}</span>
                    {m.observed && (
                      <span className="ni-pill ni-cat-statistical_trend">
                        ✓ {t('gd_observed_on')} {formatLocalizedShortDate(locale, m.observedAt.slice(0, 10))}
                      </span>
                    )}
                  </div>
                  <h3 className="ni-insight-title">{m.label}</h3>
                  {m.observationNote && <p className="ni-insight-body">{m.observationNote}</p>}

                  {editingMilestoneId === m.id ? (
                    <div className="gd-ms-form">
                      <input
                        type="text"
                        className="input"
                        value={milestoneNote}
                        placeholder={t('gd_milestone_note_ph')}
                        onChange={(e) => setMilestoneNote(e.target.value)}
                      />
                      <div className="row" style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className="btn primary"
                          disabled={savingMs}
                          onClick={() => handleSaveMilestone(m.id)}
                        >
                          {t('gd_save_obs')}
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => {
                            setEditingMilestoneId(null);
                            setMilestoneNote('');
                          }}
                        >
                          {t('gd_cancel')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <button
                        type="button"
                        className="btn ghost"
                        style={{ marginTop: 4 }}
                        onClick={() => {
                          setEditingMilestoneId(m.id);
                          setMilestoneNote(m.observationNote || '');
                        }}
                      >
                        {t('gd_mark_observed')}
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>

          <section className="card ni-refs-card">
            <div className="card-head">
              <h2 className="card-title">{t('ni_refs_title')}</h2>
              <span className="ni-pill">{t('ni_refs_badge')}</span>
            </div>
            <div className="ni-refs-list">
              {unified.milestones.sources.map((src: any) => (
                <details key={src.id} className="ni-ref-item">
                  <summary className="ni-ref-summary">
                    <strong>{src.organization}</strong> — {src.title}
                  </summary>
                  <div className="ni-ref-body">
                    <div className="ni-ref-meta" style={{ borderTop: 0, paddingTop: 0 }}>
                      <div><strong>{t('ni_refs_population')}:</strong> {src.population}</div>
                      <div><strong>{t('ni_refs_published')}:</strong> {src.publicationDate}</div>
                      <div><strong>{t('ni_refs_limitations')}:</strong> {src.limitations}</div>
                      <div>
                        <a href={src.url} target="_blank" rel="noopener noreferrer">{t('ni_refs_source')} ↗</a>
                      </div>
                    </div>
                  </div>
                </details>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
