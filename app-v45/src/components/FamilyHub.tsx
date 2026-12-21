import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import FamilyEngine from '@v44/family/familyEngine.js';
import Briefings from '@v44/family/briefings.js';
import ContextRetrieval from '@v44/family/contextRetrieval.js';
import type { BabyProfile, CareRecordItem } from '../types';
import { describeRecord, diaperLabel, formatBabyAge, formatDuration, formatElapsed, formatShortDate, formatTime, localDateKey, methodLabel, toLocalDateTimeInput } from '../lib/nurtureHelpers';
import { formatDecimal, translate, type Locale } from '../lib/i18n';

type NewRecord = Omit<CareRecordItem, 'id' | 'revision'>;
type Tab = 'overview' | 'handover' | 'briefing' | 'timeline' | 'tasks' | 'ask';
const TABS: Tab[] = ['overview', 'handover', 'briefing', 'timeline', 'tasks', 'ask'];
const DEMO_CAREGIVERS_BY_LOCALE: Record<string, string[]> = {
  'pt-PT': ['Mãe (Demo)', 'Pai (Demo)', 'Avó (Demo)'],
  'es-ES': ['Madre (Demo)', 'Padre (Demo)', 'Abuela (Demo)'],
  en: ['Mother (Demo)', 'Father (Demo)', 'Grandmother (Demo)'],
};
const getDemoCaregivers = (loc: string) => DEMO_CAREGIVERS_BY_LOCALE[loc] || (loc.startsWith('pt') ? DEMO_CAREGIVERS_BY_LOCALE['pt-PT'] : loc.startsWith('es') ? DEMO_CAREGIVERS_BY_LOCALE['es-ES'] : DEMO_CAREGIVERS_BY_LOCALE.en);
const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

interface FamilyHubProps {
  scope: any;
  locale: Locale;
  babies: BabyProfile[];
  records: CareRecordItem[];
  members: any[];
  activeBaby: BabyProfile;
  sleepTimers: Record<string, string>;
  sync: any;
  demoCaregiver: string | null;
  /** false: shared notes and tasks are read-only (release gate for signed-in families). */
  coordinationEnabled: boolean;
  onDemoCaregiver: (name: string) => void;
  onSelectBaby: (id: string) => void;
  onSave: (rec: NewRecord) => Promise<void>;
  onDelete: (rec: CareRecordItem) => void;
  onLog: (kind: 'appointment' | 'observation') => void;
  onToast: (msg: string) => void;
}

const when = (iso: string) => `${formatShortDate(localDateKey(iso))} · ${formatTime(iso)}`;

export const FamilyHub: React.FC<FamilyHubProps> = (props) => {
  const { scope, locale, babies, records, members, activeBaby, sleepTimers, sync, demoCaregiver } = props;
  const t = (k: string) => translate(locale, k);
  const [tab, setTab] = useState<Tab>('overview');
  const [hours, setHours] = useState(12);
  const [briefType, setBriefType] = useState<'daily' | 'evening' | 'weekly'>('daily');
  const [incName, setIncName] = useState(false);
  const [incNotes, setIncNotes] = useState(false);
  const [timelineBaby, setTimelineBaby] = useState('all');
  const [timelineKind, setTimelineKind] = useState<'all' | 'care' | 'coordination'>('all');
  const [limit, setLimit] = useState(30);
  const [note, setNote] = useState('');
  const [taskText, setTaskText] = useState('');
  const [taskDue, setTaskDue] = useState('');
  const [taskCat, setTaskCat] = useState('care');
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(id);
  }, []);
  // Records saved a moment ago must not look like they are in the future
  useEffect(() => setNow(Date.now()), [records]);

  // Drafts and answers belong to one baby: never carry them to another
  useEffect(() => {
    setNote('');
    setTaskText('');
    setTaskDue('');
    setAsked('');
    setQuestion('');
    setIncName(false);
    setIncNotes(false);
  }, [activeBaby.id]);

  const base = { scope, babies, records, members, sleepTimers, sync, now, timezone: TIMEZONE, locale, babyId: activeBaby.id };
  const deps = [scope, babies, records, members, sleepTimers, sync.status, sync.pendingCount, sync.conflictCount, sync.lastSyncedAt, sync.online, now, locale, activeBaby.id];
  const family = useMemo(() => FamilyEngine.analyzeFamily(base), deps);
  const handover = useMemo(() => (tab === 'handover' ? FamilyEngine.buildHandover({ ...base, hours }) : null), [...deps, tab, hours]);
  const briefing = useMemo(() => (tab === 'briefing' ? Briefings.buildBriefing({ ...base, type: briefType }) : null), [...deps, tab, briefType]);
  const answer = useMemo(() => (asked ? ContextRetrieval.answerQuestion({ ...base, question: asked }) : null), [...deps, asked]);
  const recordById = useMemo(() => new Map(records.map((r) => [r.id, r])), [records]);

  const canWrite = family.access.canWrite;
  // Release gate: shared notes, read confirmations and tasks can be lost if a pre-5.4 client edits them.
  const coordWrite = canWrite && props.coordinationEnabled;
  const babyName = (id: string) => babies.find((b) => b.id === id)?.name || '';

  async function save(rec: () => NewRecord, after?: () => void) {
    if (busy) return;
    setBusy(true);
    try {
      await props.onSave(rec());
      after?.();
    } catch {
      props.onToast(t('fh_save_failed'));
    } finally {
      setBusy(false);
    }
  }

  function who(by: any): string {
    if (!by) return '';
    const name = by.isSelf ? t('fh_by_you') : by.name || (by.userId ? `${t('fh_by_account')} ${by.userId.slice(0, 6)}` : '');
    const extra = [
      by.isSelf && by.kind !== 'this_device_pending' ? '' : t(`fh_by_${by.kind}`),
      by.membership === 'revoked' ? t('fh_by_revoked') : '',
      by.editedByOther ? t('fh_by_edited') : '',
    ].filter(Boolean).join(', ');
    return name ? (extra ? `${name} (${extra})` : name) : extra;
  }

  const evidence = (ids: string[]) => (
    <details className="ni-details">
      <summary>{t('fh_evidence')}: {ids.length}</summary>
      <div className="ni-details-body">
        <div>{t('fh_how')}</div>
        <ul className="fh-plain-list">
          {ids.slice(0, 40).map((id) => {
            const r = recordById.get(id);
            return r ? <li key={id}>{when(r.at)} · {describeRecord(r).title}</li> : null;
          })}
        </ul>
        {ids.length > 40 && <div>+{ids.length - 40}</div>}
      </div>
    </details>
  );

  const fresh = family.freshness;
  const freshClass = fresh.state === 'synced' ? 'ok' : ['simulated', 'local_only'].includes(fresh.state) ? '' : 'warn';
  const duplicates = family.duplicates.filter((d: any) => d.babyId === activeBaby.id);
  const tasks = family.tasks.filter((x: any) => x.babyId === activeBaby.id);
  const prep = tasks.filter((x: any) => x.category === 'appointment');

  if (!family.access.canRead) {
    return <section className="card" role="alert">{t('fh_no_access')}</section>;
  }

  const taskRow = (x: any) => (
    <li key={x.id} className="timeline-item">
      <div>
        <div className={`timeline-title ${x.done ? 'fh-done' : ''}`}>{x.text}</div>
        <div className="timeline-meta">
          {x.done
            ? `${t('fh_done')} · ${when(x.doneAt)} · ${who(x.doneBy)}`
            : [x.due && when(x.due), x.due && x.dueMs < now && t('fh_overdue'), t(`fh_cat_${x.category}`), who(x.by)].filter(Boolean).join(' · ')}
        </div>
      </div>
      {coordWrite && (
        <div className="timeline-actions">
          <button
            type="button"
            className="btn"
            disabled={busy}
            aria-label={`${x.done ? t('fh_reopen') : t('fh_complete')}: ${x.text}`}
            onClick={() => save(() => FamilyEngine.build.taskState(scope, {
              babyId: x.babyId, ref: x.id, done: !x.done,
              label: `${x.done ? t('fh_task_reopen_label') : t('fh_task_done_label')}: ${x.text}`,
            }))}
          >
            {x.done ? t('fh_reopen') : t('fh_complete')}
          </button>
          <button type="button" className="btn ghost" aria-label={`${t('fh_remove')}: ${x.text}`} onClick={() => props.onDelete(x.record)}>×</button>
        </div>
      )}
    </li>
  );

  const fact = (label: string, main: string, sub: string) => (
    <div className="ni-stat-box" key={label}>
      <span className="muted">{label}</span>
      <strong>{main}</strong>
      <span className="muted">{sub}</span>
    </div>
  );
  const feedText = (r: CareRecordItem) => `${methodLabel(r.method)} · ${r.ml != null ? `${r.ml} ml` : t('fh_no_volume')}`;
  const totalsRow = (agg: any) => (
    <>
      <td>{agg.feeds.count || '—'}</td>
      <td>{agg.feeds.measuredMl !== null ? `${agg.feeds.measuredMl} ml` : '—'}</td>
      <td>{agg.sleep.totalMin !== null ? formatDuration(agg.sleep.totalMin) : '—'}</td>
      <td>{agg.diapers.count || '—'}</td>
    </>
  );

  const shareText = briefing?.available ? Briefings.toShareText(briefing, { includeName: incName, includeNotes: incNotes, timezone: TIMEZONE }) : '';

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(shareText);
      props.onToast(t('fh_copied'));
    } catch {
      props.onToast(t('fh_copy_failed'));
    }
  }

  function printSummary() {
    document.body.classList.add('fh-printing');
    window.addEventListener('afterprint', () => document.body.classList.remove('fh-printing'), { once: true });
    window.print();
  }

  return (
    <div className="ni-root" data-testid="family-hub">
      <header className="page-head">
        <div>
          <h1 className="page-title">{t('fh_title')}</h1>
          <p className="page-sub">{activeBaby.name} · {formatBabyAge(activeBaby.birth)}</p>
        </div>
        {demoCaregiver && (
          <div className="fh-demo-as">
            <label htmlFor="fh-demo-as">{t('fh_demo_as')}</label>
            <select id="fh-demo-as" data-testid="demo-caregiver" value={demoCaregiver} onChange={(e) => props.onDemoCaregiver(e.target.value)}>
              {getDemoCaregivers(locale).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
        )}
      </header>

      <div className="fh-fresh" role="status" data-testid="freshness" data-state={fresh.state}>
        <span className={`pill ${freshClass}`}>
          {t(`fh_fresh_${fresh.state}`)}{fresh.state === 'pending' || (fresh.state === 'offline' && fresh.pendingCount > 0) ? ` · ${fresh.pendingCount}` : ''}
        </span>
        <span className="muted">
          {t(`fh_sub_${fresh.state}`)}
          {fresh.lastSyncedAt && scope.mode === 'account' ? ` ${t('fh_last_sync')}: ${when(fresh.lastSyncedAt)}.` : ''}
        </span>
      </div>
      {!canWrite && <p className="ni-note-chip">{t('fh_read_only')}</p>}
      {canWrite && !props.coordinationEnabled && <p className="ni-note-chip" data-testid="coordination-gated">{t('fh_coord_gated')}</p>}

      <nav className="gd-subnav" aria-label={t('fh_tabs')}>
        {TABS.map((id) => (
          <button key={id} type="button" className={`gd-subnav-btn ${tab === id ? 'active' : ''}`} aria-pressed={tab === id} data-testid={`family-tab-${id}`} onClick={() => setTab(id)}>
            {t(`fh_tab_${id}`)}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <div className="fh-grid" data-testid="family-overview">
          {family.babies.map((v: any) => (
            <section key={v.baby.id} className="card">
              <div className="card-head">
                <h2 className="card-title">{v.baby.name}</h2>
                {babies.length > 1 && (
                  <button type="button" className={`chip ${v.baby.id === activeBaby.id ? 'active' : ''}`} aria-pressed={v.baby.id === activeBaby.id} onClick={() => props.onSelectBaby(v.baby.id)}>
                    {v.baby.id === activeBaby.id ? t('fh_selected') : t('fh_select')}
                  </button>
                )}
              </div>
              <div className="fh-facts">
                {fact(t('fh_last_feed'), v.latest.feed ? formatElapsed(v.latest.feed.at) : t('fh_not_recorded'), v.latest.feed ? feedText(v.latest.feed) : '')}
                {fact(t('fh_last_diaper'), v.latest.diaper ? formatElapsed(v.latest.diaper.at) : t('fh_not_recorded'), v.latest.diaper ? diaperLabel(v.latest.diaper.diaper || 'unknown') : '')}
                {fact(t('fh_last_sleep'), v.latest.sleep ? formatElapsed(v.latest.sleep.at) : t('fh_not_recorded'), v.latest.sleep?.minutes ? formatDuration(v.latest.sleep.minutes) : '')}
                {fact(t('fh_last_weight'), v.latest.weight ? `${formatDecimal(locale, v.latest.weight.weight_g / 1000)} kg` : t('fh_not_recorded'), v.latest.weight ? formatShortDate(localDateKey(v.latest.weight.at)) : '')}
              </div>
              <div className="fh-table-wrap">
                <table className="fh-table">
                  <thead><tr><td /><th scope="col">{t('fh_feeds')}</th><th scope="col">{t('fh_measured')}</th><th scope="col">{t('fh_sleep')}</th><th scope="col">{t('fh_diapers')}</th></tr></thead>
                  <tbody>
                    <tr><th scope="row">{t('fh_24h')}</th>{totalsRow(v.rolling24h)}</tr>
                    <tr><th scope="row">{t('fh_today')}</th>{totalsRow(v.today)}</tr>
                    <tr><th scope="row">{t('fh_week')}</th>{totalsRow(v.week)}</tr>
                  </tbody>
                </table>
              </div>
              <p className="muted fh-small">
                {t('fh_tasks_open')}: {v.openTasks} · {t('fh_unread')}: {v.unacknowledgedHandovers}
              </p>
              {evidence([...new Set([...v.rolling24h.feeds.recordIds, ...v.rolling24h.sleep.recordIds, ...v.rolling24h.diapers.recordIds])] as string[])}
            </section>
          ))}
          {duplicates.length > 0 && (
            <section className="card" data-testid="possible-duplicates">
              <h2 className="card-title">{t('fh_duplicates')} ({duplicates.length})</h2>
              <p className="muted fh-small">{t('fh_duplicates_note')}</p>
              <ul className="fh-plain-list">
                {duplicates.slice(0, 5).map((d: any) => (
                  <li key={d.recordIds.join()}>
                    {d.recordIds.map((id: string) => { const r = recordById.get(id); return r ? `${when(r.at)} · ${describeRecord(r).title}${r.caregiver ? ` · ${r.caregiver}` : ''}` : ''; }).join('  |  ')}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {tab === 'handover' && handover?.available && (
        <div className="fh-grid" data-testid="family-handover">
          <section className="card">
            <div className="ni-toolbar">
              <div>
                <h2 className="card-title">{t('fh_tab_handover')}</h2>
                <p className="muted fh-small">{t('fh_handover_sub')}</p>
              </div>
              <div className="ni-seg" role="group" aria-label={t('fh_period')}>
                {[4, 8, 12, 24].map((h) => (
                  <button key={h} type="button" className={`ni-seg-btn ${hours === h ? 'active' : ''}`} aria-pressed={hours === h} onClick={() => setHours(h)}>{h} h</button>
                ))}
              </div>
            </div>
            <div className="fh-facts">
              {fact(t('fh_last_feed'), handover.lastFeed ? formatElapsed(handover.lastFeed.record.at) : t('fh_not_recorded'), handover.lastFeed ? `${feedText(handover.lastFeed.record)} · ${who(handover.lastFeed.by)}` : '')}
              {fact(t('fh_last_diaper'), handover.lastDiaper ? formatElapsed(handover.lastDiaper.record.at) : t('fh_not_recorded'), handover.lastDiaper ? `${diaperLabel(handover.lastDiaper.record.diaper || 'unknown')} · ${who(handover.lastDiaper.by)}` : '')}
              {fact(t('fh_last_sleep'), handover.lastSleep ? (handover.lastSleep.endIso ? `${formatTime(handover.lastSleep.record.at)}–${formatTime(handover.lastSleep.endIso)}` : formatTime(handover.lastSleep.record.at)) : t('fh_not_recorded'), handover.lastSleep ? `${formatShortDate(localDateKey(handover.lastSleep.record.at))} · ${who(handover.lastSleep.by)}` : '')}
              {fact(t('fh_measurements'), handover.measurements.weight ? `${formatDecimal(locale, handover.measurements.weight.record.weight_g / 1000)} kg` : t('fh_not_recorded'),
                [handover.measurements.length && `${handover.measurements.length.record.length_cm.toLocaleString(locale)} cm`, handover.measurements.head && `${t('fh_hc')} ${handover.measurements.head.record.head_cm.toLocaleString(locale)} cm`, handover.measurements.weight && formatShortDate(localDateKey(handover.measurements.weight.record.at))].filter(Boolean).join(' · '))}
            </div>
            {handover.activeSleepStartIso && <p className="ni-note-chip">{t('fh_sleeping_since')} {formatTime(handover.activeSleepStartIso)}</p>}
            {handover.feedGapsMin.length > 0 && (
              <p className="fh-small"><strong>{t('fh_gaps')}:</strong> {handover.feedGapsMin.map((m: number) => formatDuration(m)).join(' · ')}</p>
            )}
            <p className="muted fh-small">{t('fh_gaps_note')}</p>
            <div className="fh-table-wrap">
              <table className="fh-table">
                <thead><tr><td /><th scope="col">{t('fh_feeds')}</th><th scope="col">{t('fh_measured')}</th><th scope="col">{t('fh_sleep')}</th><th scope="col">{t('fh_diapers')}</th></tr></thead>
                <tbody><tr><th scope="row">{hours} h</th>{totalsRow(handover.totals)}</tr></tbody>
              </table>
            </div>
            <ul className="fh-plain-list muted fh-small">
              {handover.limitations.map((l: string) => <li key={l}>{t(`fh_lim_${l}`)}</li>)}
            </ul>
            {evidence([...new Set([...handover.totals.feeds.recordIds, ...handover.totals.sleep.recordIds, ...handover.totals.diapers.recordIds])] as string[])}
          </section>

          <section className="card">
            <h2 className="card-title">{t('fh_handover_notes')}</h2>
            {coordWrite && (
              <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) save(() => FamilyEngine.build.handover(scope, { babyId: activeBaby.id, text: note }), () => setNote('')); }}>
                <div className="field">
                  <label htmlFor="fh-note">{t('fh_leave_note')}</label>
                  <textarea id="fh-note" data-testid="handover-note" rows={2} maxLength={1000} value={note} placeholder={t('fh_leave_note_ph')} onChange={(e) => setNote(e.target.value)} />
                </div>
                <button type="submit" className="btn primary" data-testid="save-handover" disabled={busy || !note.trim()}>{t('fh_save_note')}</button>
              </form>
            )}
            {handover.handovers.length === 0 ? <p className="muted">{t('fh_no_handovers')}</p> : (
              <ul className="timeline" data-testid="handover-list">
                {handover.handovers.map((h: any) => {
                  const mine = demoCaregiver ? h.by.name === demoCaregiver : scope.mode === 'account' && h.by.isSelf;
                  const readByMe = h.acknowledgements.some((a: any) => (demoCaregiver ? a.by.name === demoCaregiver : a.by.isSelf));
                  return (
                    <li key={h.id} className="timeline-item">
                      <div>
                        <div className="timeline-title fh-wrap">{h.text}</div>
                        <div className="timeline-meta">{when(h.at)} · {who(h.by)}</div>
                        <div className="timeline-meta">
                          {h.acknowledgements.length ? `${t('fh_read_by')}: ${h.acknowledgements.map((a: any) => `${who(a.by)} ${formatTime(a.at)}`).join(', ')}` : t('fh_not_read')}
                        </div>
                      </div>
                      {coordWrite && !mine && !readByMe && (
                        <button type="button" className="btn" data-testid="ack-handover" disabled={busy}
                          onClick={() => save(() => FamilyEngine.build.acknowledge(scope, { babyId: h.babyId, ref: h.id, label: t('fh_ack_label') }))}>
                          {t('fh_mark_read')}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="muted fh-small">{t('fh_ack_note')}</p>
          </section>

          <section className="card">
            <h2 className="card-title">{t('fh_notes')}</h2>
            {handover.notes.length === 0 ? <p className="muted">{t('fh_no_notes')}</p> : (
              <ul className="fh-plain-list">
                {handover.notes.map((n: any) => <li key={n.record.id}>{when(n.record.at)} · {[describeRecord(n.record).title, describeRecord(n.record).detail].filter(Boolean).join(': ')} · {who(n.by)}</li>)}
              </ul>
            )}
            <h3 className="fh-h3">{t('fh_tasks_open')}</h3>
            {handover.openTasks.length ? <ul className="timeline">{handover.openTasks.map(taskRow)}</ul> : <p className="muted">{t('fh_no_tasks')}</p>}
            <h3 className="fh-h3">{t('fh_upcoming')}</h3>
            {handover.appointments.length ? (
              <ul className="fh-plain-list">{handover.appointments.map((a: any) => <li key={a.id}>{when(a.at)} · {a.title || describeRecord(a).title}</li>)}</ul>
            ) : <p className="muted">{t('fh_calendar_empty')}</p>}
          </section>
        </div>
      )}

      {tab === 'briefing' && briefing?.available && (
        <div className="fh-grid" data-testid="family-briefing">
          <section className="card">
            <div className="ni-toolbar">
              <div>
                <h2 className="card-title">{briefing.title}</h2>
                <p className="muted fh-small">{when(briefing.period.startIso)} – {when(briefing.period.endIso)}</p>
              </div>
              <div className="ni-seg" role="group" aria-label={t('fh_period')}>
                {(['daily', 'evening', 'weekly'] as const).map((b) => (
                  <button key={b} type="button" className={`ni-seg-btn ${briefType === b ? 'active' : ''}`} aria-pressed={briefType === b} data-testid={`brief-${b}`} onClick={() => setBriefType(b)}>{t(`fh_brief_${b}`)}</button>
                ))}
              </div>
            </div>
            {briefing.sections.map((s: any) => (
              <div key={s.id}>
                <h3 className="fh-h3">{s.title}</h3>
                <ul className="fh-plain-list">{s.lines.map((l: any) => <li key={l.text}>{l.text}</li>)}</ul>
              </div>
            ))}
            {briefing.notes.length > 0 && (
              <>
                <h3 className="fh-h3">{t('fh_caregiver_notes')}</h3>
                <ul className="fh-plain-list">{briefing.notes.map((n: any) => <li key={n.id}>{when(n.at)} · {n.text}</li>)}</ul>
              </>
            )}
            <details className="ni-details">
              <summary>{t('fh_limitations')}</summary>
              <ul className="fh-plain-list ni-details-body">{briefing.limitations.map((l: string) => <li key={l}>{l}</li>)}</ul>
            </details>
            {evidence(briefing.sources.map((s: any) => s.id))}
          </section>

          <section className="card">
            <h2 className="card-title">{t('fh_share_title')}</h2>
            <p className="muted fh-small">{t('fh_share_note')}</p>
            <div className="row">
              <label className="fh-check"><input type="checkbox" checked={incName} onChange={(e) => setIncName(e.target.checked)} /> {t('fh_inc_name')}</label>
              <label className="fh-check"><input type="checkbox" checked={incNotes} onChange={(e) => setIncNotes(e.target.checked)} /> {t('fh_inc_notes')}</label>
            </div>
            <pre className="fh-preview" data-testid="share-preview" tabIndex={0} aria-label={t('fh_preview')}>{shareText}</pre>
            <div className="row">
              <button type="button" className="btn primary" onClick={copySummary}>{t('fh_copy')}</button>
              {typeof navigator.share === 'function' && (
                <button type="button" className="btn" onClick={() => navigator.share({ text: shareText }).catch(() => {})}>{t('fh_share')}</button>
              )}
              <button type="button" className="btn" data-testid="print-summary" onClick={printSummary}>{t('fh_print')}</button>
            </div>
          </section>
          <PrintSheet base={base} family={family} prep={prep} baby={activeBaby} locale={locale} includeName={incName} includeNotes={incNotes} />
        </div>
      )}

      {tab === 'timeline' && (
        <section className="card" data-testid="family-timeline">
          <h2 className="card-title">{t('fh_tab_timeline')}</h2>
          <p className="muted fh-small">{t('fh_timeline_sub')}</p>
          <div className="chip-group fh-filters">
            {babies.length > 1 && [['all', t('fh_all_babies')], ...babies.map((b) => [b.id, b.name])].map(([id, label]) => (
              <button key={id} type="button" className={`chip ${timelineBaby === id ? 'active' : ''}`} aria-pressed={timelineBaby === id} onClick={() => { setTimelineBaby(id); setLimit(30); }}>{label}</button>
            ))}
          </div>
          <div className="chip-group fh-filters">
            {([['all', 'fh_all_types'], ['care', 'fh_care'], ['coordination', 'fh_coordination']] as const).map(([id, key]) => (
              <button key={id} type="button" className={`chip ${timelineKind === id ? 'active' : ''}`} aria-pressed={timelineKind === id} onClick={() => { setTimelineKind(id); setLimit(30); }}>{t(key)}</button>
            ))}
          </div>
          {(() => {
            const list = family.timeline.filter((x: any) =>
              (timelineBaby === 'all' || x.babyId === timelineBaby) && (timelineKind === 'all' || (timelineKind === 'coordination') === Boolean(x.coord)));
            if (!list.length) return <p className="muted">{t('fh_empty_timeline')}</p>;
            return (
              <>
                <ul className="timeline">
                  {list.slice(0, limit).map((x: any) => {
                    const d = describeRecord(x.record);
                    return (
                      <li key={`${x.type}:${x.id}`} className="timeline-item">
                        <div>
                          <div className="timeline-title fh-wrap">{d.title}{d.detail ? `: ${d.detail}` : ''}</div>
                          <div className="timeline-meta">{when(x.at)}{babies.length > 1 ? ` · ${babyName(x.babyId)}` : ''} · {who(x.by)}</div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {list.length > limit && <button type="button" className="btn" onClick={() => setLimit(limit + 30)}>{t('fh_more')}</button>}
              </>
            );
          })()}
        </section>
      )}

      {tab === 'tasks' && (
        <div className="fh-grid" data-testid="family-tasks">
          <section className="card">
            <h2 className="card-title">{t('fh_tab_tasks')} · {activeBaby.name}</h2>
            {coordWrite && (
              <form onSubmit={(e) => {
                e.preventDefault();
                if (taskText.trim()) save(() => FamilyEngine.build.task(scope, { babyId: activeBaby.id, text: taskText, due: taskDue ? new Date(taskDue).toISOString() : null, category: taskCat }), () => { setTaskText(''); setTaskDue(''); });
              }}>
                <div className="field">
                  <label htmlFor="fh-task">{t('fh_new_task')}</label>
                  <input id="fh-task" data-testid="task-text" type="text" maxLength={200} value={taskText} placeholder={t('fh_task_ph')} onChange={(e) => setTaskText(e.target.value)} />
                </div>
                <div className="fh-two">
                  <div className="field">
                    <label htmlFor="fh-task-cat">{t('fh_task_for')}</label>
                    <select id="fh-task-cat" value={taskCat} onChange={(e) => setTaskCat(e.target.value)}>
                      {FamilyEngine.TASK_CATEGORIES.map((c: string) => <option key={c} value={c}>{t(`fh_cat_${c}`)}</option>)}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="fh-task-due">{t('fh_task_due')}</label>
                    <input id="fh-task-due" type="datetime-local" min={toLocalDateTimeInput()} value={taskDue} onChange={(e) => setTaskDue(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="btn primary" data-testid="add-task" disabled={busy || !taskText.trim()}>{t('fh_add_task')}</button>
              </form>
            )}
            <p className="muted fh-small">{t('fh_task_no_alarm')}</p>
            {tasks.filter((x: any) => x.category !== 'appointment').length ? (
              <ul className="timeline" data-testid="task-list">{tasks.filter((x: any) => x.category !== 'appointment').slice(0, 40).map(taskRow)}</ul>
            ) : <p className="muted">{t('fh_no_tasks')}</p>}
          </section>
          <section className="card">
            <h2 className="card-title">{t('fh_prep')}</h2>
            {prep.length ? <ul className="timeline">{prep.slice(0, 40).map(taskRow)}</ul> : <p className="muted">{t('fh_prep_empty')}</p>}
          </section>
          <section className="card" data-testid="family-calendar">
            <div className="card-head">
              <h2 className="card-title">{t('fh_calendar')}</h2>
              {canWrite && <button type="button" className="btn" onClick={() => props.onLog('appointment')}>{t('fh_add_appointment')}</button>}
            </div>
            {family.calendar.length ? family.calendar.map((d: any) => (
              <div key={d.dayKey}>
                <h3 className="fh-h3">{formatShortDate(d.dayKey)}</h3>
                <ul className="fh-plain-list">
                  {d.items.map((i: any) => <li key={`${i.kind}${i.id}`}>{formatTime(i.at)} · {i.title || describeRecord(recordById.get(i.id)!).title}{babies.length > 1 ? ` · ${babyName(i.babyId)}` : ''}{i.kind === 'task' && i.past ? ` · ${t('fh_overdue')}` : ''}</li>)}
                </ul>
              </div>
            )) : <p className="muted">{t('fh_calendar_empty')}</p>}
          </section>
        </div>
      )}

      {tab === 'ask' && (
        <div className="fh-grid" data-testid="family-ask">
          <section className="card">
            <h2 className="card-title">{t('fh_ask_title')}</h2>
            <p className="muted fh-small">{t('fh_ask_sub')}</p>
            <form onSubmit={(e) => { e.preventDefault(); setAsked(question.trim()); }}>
              <div className="field">
                <label htmlFor="fh-q">{t('fh_ask_label')}</label>
                <input id="fh-q" data-testid="ask-input" type="text" maxLength={200} value={question} onChange={(e) => setQuestion(e.target.value)} />
              </div>
              <button type="submit" className="btn primary" data-testid="ask-submit" disabled={!question.trim()}>{t('fh_ask_btn')}</button>
            </form>
            <div className="chip-group fh-filters">
              {['fh_ask_q1', 'fh_ask_q2', 'fh_ask_q3'].map((k) => (
                <button key={k} type="button" className="chip" onClick={() => { setQuestion(t(k)); setAsked(t(k)); }}>{t(k)}</button>
              ))}
            </div>
            {answer && (
              <div className="ni-insight-item" role="status" data-testid="ask-answer">
                <p className="fh-wrap">{answer.answer}</p>
                {answer.evidenceIds.length > 0 && evidence(answer.evidenceIds)}
              </div>
            )}
          </section>
          <section className="card">
            <h2 className="card-title">{t('fh_ext_ai')}</h2>
            <p className="muted">{t('fh_ext_ai_off')}</p>
          </section>
        </div>
      )}
    </div>
  );
};

/** Printable appointment summary. Rendered outside the app root and visible only while the user is printing. */
const PrintSheet: React.FC<{
  base: any; family: any; prep: any[]; baby: BabyProfile; locale: Locale; includeName: boolean; includeNotes: boolean;
}> = ({ base, family, prep, baby, locale, includeName, includeNotes }) => {
  const t = (k: string) => translate(locale, k);
  const weekly = Briefings.buildBriefing({ ...base, type: 'weekly' });
  if (!weekly.available) return null;
  const growth = family.timeline.filter((x: any) => x.babyId === baby.id && x.type === 'growth').slice(0, 8).map((x: any) => x.record);
  const open = prep.filter((x) => !x.done);
  return createPortal(
    <div className="fh-print" lang={locale}>
      <h1>{t('fh_print_title')}</h1>
      <p>
        {includeName ? `${baby.name} · ` : ''}{formatBabyAge(baby.birth)}
        {includeName && baby.birth ? ` · ${t('fh_birth')}: ${formatShortDate(localDateKey(baby.birth))}` : ''}
        {baby.gestation ? ` · ${t('fh_gestation')}: ${baby.gestation}` : ''}
      </p>
      <p>{t('fh_print_note')} {t('fh_generated')} {when(new Date(base.now).toISOString())}.</p>
      <h2>{t('fh_measurements')}</h2>
      {growth.length ? <ul>{growth.map((r: CareRecordItem) => <li key={r.id}>{formatShortDate(localDateKey(r.at))}: {describeRecord(r).title}</li>)}</ul> : <p>{t('fh_not_recorded')}</p>}
      <h2>{weekly.title} ({when(weekly.period.startIso)} – {when(weekly.period.endIso)})</h2>
      {weekly.sections.map((s: any) => (
        <div key={s.id}><h3>{s.title}</h3><ul>{s.lines.map((l: any) => <li key={l.text}>{l.text}</li>)}</ul></div>
      ))}
      {includeNotes && weekly.notes.length > 0 && (<><h2>{t('fh_caregiver_notes')}</h2><ul>{weekly.notes.map((n: any) => <li key={n.id}>{when(n.at)}: {n.text}</li>)}</ul></>)}
      {open.length > 0 && (<><h2>{t('fh_print_questions')}</h2><ul>{open.map((x) => <li key={x.id}>☐ {x.text}</li>)}</ul></>)}
      <h2>{t('fh_limitations')}</h2>
      <ul>{weekly.limitations.map((l: string) => <li key={l}>{l}</li>)}</ul>
    </div>,
    document.body
  );
};
