import React, { useEffect, useMemo, useState } from 'react';
import Platform from '@v44/platform/adapters.js';
import Version from '@v44/version.js';
import Reminders from '@v44/notifications/reminderEngine.js';
import Entitlements from '@v44/entitlements/boundaries.js';
import type { BabyProfile, CareRecordItem, ThemeMode } from '../types';
import { translate, type Locale } from '../lib/i18n';
import {
  exportCalendarIcs,
  exportCsvRecords,
  exportEncryptedBackup,
  exportPlainBackup,
  exportPremiumPdf,
  extractTextFromLocalFile,
  hashBabyMapping,
  parseLocalDocument,
  previewLegacyBackupImport,
  readImportSourceFiles,
  searchKnowledge,
  verifyImportAuthorization,
  type ImportSourceFile,
} from '../lib/parityBridge';

interface ParityToolsProps {
  locale: Locale;
  babies: BabyProfile[];
  records: CareRecordItem[];
  activeBaby: BabyProfile | null;
  theme: ThemeMode;
  sleepTimers: Record<string, string>;
  installPrompt: any;
  swUpdateReady: boolean;
  isCloudSignedIn: boolean;
  accountId: string;
  accountLabel: string;
  familyId: string;
  familyLabel: string;
  onApplySwUpdate: () => void;
  onImportAuthorizedPlan: (preview: any) => Promise<any>;
  onApplyDocProposals: (proposals: any) => Promise<number>;
  onSavePrivacyPrefs: (prefs: { retentionDays: number | null; consentVersion: string }) => Promise<void>;
  onClearLocalDeviceData: () => Promise<void>;
  onDeleteCloudAccountData: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const ParityTools: React.FC<ParityToolsProps> = ({
  locale,
  babies,
  records,
  activeBaby,
  theme,
  sleepTimers,
  installPrompt,
  swUpdateReady,
  isCloudSignedIn,
  accountId,
  accountLabel,
  familyId,
  familyLabel,
  onApplySwUpdate,
  onImportAuthorizedPlan,
  onApplyDocProposals,
  onSavePrivacyPrefs,
  onClearLocalDeviceData,
  onDeleteCloudAccountData,
  onToast,
}) => {
  const t = (key: string, fields: Record<string, string | number> = {}) =>
    translate(locale, key).replace(/\{(\w+)\}/g, (match, field) => String(fields[field] ?? match));
  const entitlements = useMemo(() => Entitlements.createEntitlements({ edition: 'beta-free' }), []);
  const [reportDays, setReportDays] = useState<number | null>(14);
  const [vaultPass, setVaultPass] = useState('');
  const [importPass, setImportPass] = useState('');
  const [importFiles, setImportFiles] = useState<ImportSourceFile[]>([]);
  const [importFileNames, setImportFileNames] = useState<string[]>([]);
  const [importSourceHash, setImportSourceHash] = useState('');
  const [explicitBabyMapping, setExplicitBabyMapping] = useState<Record<string, string>>({});
  const [reconciliationReport, setReconciliationReport] = useState<any>(null);
  const [notifPrefs, setNotifPrefs] = useState(() => {
    try {
      const saved = localStorage.getItem('nurture-notif-prefs');
      return saved ? { ...Reminders.DEFAULT_PREFS, ...JSON.parse(saved) } : { ...Reminders.DEFAULT_PREFS };
    } catch {
      return { ...Reminders.DEFAULT_PREFS };
    }
  });
  const [retentionDays, setRetentionDays] = useState<string>(() => {
    try { return localStorage.getItem('nurture-retention-days') || ''; } catch { return ''; }
  });
  const [resolutionState, setResolutionState] = useState<{
    timezoneMap: Record<string, string>;
    rekeyIds: Record<string, string>;
    reassignOrphanBaby: Record<string, string>;
    correctedTimestamps: Record<string, string>;
    babyNameDecisions: Record<string, { action: string }>;
  }>({ timezoneMap: {}, rekeyIds: {}, reassignOrphanBaby: {}, correctedTimestamps: {}, babyNameDecisions: {} });
  const [authorizeImport, setAuthorizeImport] = useState(false);
  const [importPreview, setImportPreview] = useState<any>(null);
  useEffect(() => {
    setAuthorizeImport(false);
    setImportPreview(null);
    setExplicitBabyMapping({});
  }, [activeBaby?.id, isCloudSignedIn, accountId, familyId]);
  const [docText, setDocText] = useState('');
  const [docEngine, setDocEngine] = useState('');
  const [docBusy, setDocBusy] = useState(false);
  const [docResult, setDocResult] = useState<any>(null);
  const [knowledgeQuery, setKnowledgeQuery] = useState('');
  const [toolMsg, setToolMsg] = useState('');

  const appointments = useMemo(
    () => records.filter((r) => r.babyId === activeBaby?.id && (r.type === 'appointment' || r.collection === 'appointments')),
    [records, activeBaby]
  );
  const knowledgeTopics = useMemo(() => searchKnowledge(knowledgeQuery), [knowledgeQuery]);

  async function handlePdf() {
    if (!activeBaby) return;
    try {
      await exportPremiumPdf(babies, records, activeBaby.id, reportDays);
      onToast(t('parity_pdf_done'));
    } catch (err) {
      setToolMsg(err instanceof Error ? err.message : t('ui_pdf_failed'));
    }
  }

  async function handleCsv() {
    if (!activeBaby) return;
    try {
      await exportCsvRecords(babies, records, activeBaby.id, reportDays);
      onToast(t('parity_csv_done'));
    } catch (err) {
      setToolMsg(err instanceof Error ? err.message : t('ui_csv_failed'));
    }
  }

  async function runPreviewWithResolutions(nextRes = resolutionState, nextBabyMap = explicitBabyMapping) {
    try {
      const prev = await previewLegacyBackupImport(importFiles, importPass, nextRes, activeBaby, records, nextBabyMap, {
        accountId,
        familyId,
      });
      const babyMappingHash = await hashBabyMapping(nextBabyMap);
      setAuthorizeImport(false);
      setImportPreview({
        ...prev,
        sourceHash: importSourceHash,
        rawSources: importFiles,
        explicitBabyMapping: { ...nextBabyMap },
        targetBabyId: activeBaby?.id || null,
        authorizationBinding: {
          sourceHash: importSourceHash,
          accountId,
          familyId,
          babyId: activeBaby?.id || null,
          babyMappingHash,
        },
      });
      const uIssues = (prev.universalMeta?.invalidRows?.length || 0) + (prev.universalMeta?.unresolvedBabies?.length || 0) + (prev.universalMeta?.reconciliation?.conflicts?.length || 0);
      setToolMsg(
        t('parity_preview_counts', { babies: prev.counts.babies, records: prev.counts.totalRecords, issues: prev.blockingIssues.length + uIssues })
      );
    } catch (err) {
      setToolMsg((err instanceof Error && err.message.trim()) ? err.message : t('parity_import_error'));
    }
  }

  async function applyResolutionField(
    bucket: 'timezoneMap' | 'rekeyIds' | 'reassignOrphanBaby' | 'correctedTimestamps',
    key: string,
    value: string
  ) {
    const next = { ...resolutionState, [bucket]: { ...resolutionState[bucket], [key]: value } };
    setResolutionState(next);
    if (importFiles.length > 0) await runPreviewWithResolutions(next);
  }

  async function handleExecuteImport() {
    if (!importPreview || !authorizeImport || importPreview.requiresResolution) return;
    const check = await verifyImportAuthorization(importPreview.authorizationBinding, {
      sources: importFiles,
      accountId,
      familyId,
      babyId: activeBaby?.id || null,
      babyMapping: explicitBabyMapping,
    });
    if (!check.ok) {
      setAuthorizeImport(false);
      setToolMsg(t('parity_source_or_dest_changed'));
      return;
    }
    const report = await onImportAuthorizedPlan(importPreview);
    setReconciliationReport(report);
    if (report?.reconciled) {
      setImportPreview(null);
      setAuthorizeImport(false);
      setResolutionState({ timezoneMap: {}, rekeyIds: {}, reassignOrphanBaby: {}, correctedTimestamps: {}, babyNameDecisions: {} });
      setImportFiles([]);
      setImportFileNames([]);
      setImportSourceHash('');
      onToast(t('parity_import_success', { imported: report.importedCount, resumed: report.skippedResumedCount }));
    } else {
      onToast(t('parity_import_partial', { errors: report?.failedCount || 0 }));
    }
  }

  async function handleDocFile(file: File) {
    setDocBusy(true);
    setToolMsg('');
    try {
      const { text, engine } = await extractTextFromLocalFile(file);
      setDocText(text);
      setDocEngine(engine);
      setDocResult(parseLocalDocument(text, activeBaby));
      onToast(t('parity_doc_loaded', { engine }));
    } catch (err) {
      setToolMsg(err instanceof Error ? err.message : t('parity_doc_error'));
    } finally {
      setDocBusy(false);
    }
  }

  return (
    <>
      {/* 1. Reports & CSV */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>{t('pt_reports')}</h2>
        <div className="chip-group" style={{ marginBottom: 10 }}>
          {([[7, '7d'], [14, '14d'], [30, '30d'], [null, t('filter_all')]] as const).map(([val, lbl]) => (
            <button key={lbl} type="button" className={`chip ${reportDays === val ? 'active' : ''}`} onClick={() => setReportDays(val)}>
              {lbl}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn primary" onClick={handlePdf} disabled={!activeBaby}>{t('pt_gen_pdf')}</button>
          <button type="button" className="btn" onClick={handleCsv} disabled={!activeBaby}>{t('pt_gen_csv')}</button>
        </div>
      </section>

      {/* 2. Encrypted & JSON Backups + Record-Specific Resumable Legacy Migration */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>{t('pt_backups')}</h2>
        <div className="row" style={{ marginBottom: 10 }}>
          <button type="button" className="btn" onClick={() => exportPlainBackup(babies, records, activeBaby?.id || '', theme, sleepTimers).then(() => onToast(t('parity_json_done')))}>
            {t('parity_json_export')}
          </button>
        </div>
        <div className="field">
          <label htmlFor="v-pass">{t('parity_vault_password')}</label>
          <div className="row">
            <input id="v-pass" type="password" value={vaultPass} onChange={(e) => setVaultPass(e.target.value)} placeholder={t('parity_min_password')} style={{ flex: 1 }} />
            <button
              type="button"
              className="btn"
              disabled={vaultPass.length < 12}
              onClick={async () => {
                try {
                  await exportEncryptedBackup(babies, records, activeBaby?.id || '', theme, sleepTimers, vaultPass);
                  setVaultPass('');
                  onToast(t('parity_vault_done'));
                } catch (err) {
                  setToolMsg(err instanceof Error ? err.message : t('parity_vault_error'));
                }
              }}
            >
              {t('parity_vault_export')}
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="imp-json">{t('parity_import_backup')}</label>
          <input
            id="imp-json"
            type="file"
            multiple
            accept=".json,.fcbackup,.csv,application/json,text/csv"
            onChange={async (e) => {
              const files = Array.from(e.target.files || []);
              if (files.length) {
                const { sources, batchHash } = await readImportSourceFiles(files);
                setImportFiles(sources);
                setImportFileNames(sources.map((s) => s.name));
                setImportSourceHash(batchHash);
                setExplicitBabyMapping({});
                setResolutionState({ timezoneMap: {}, rekeyIds: {}, reassignOrphanBaby: {}, correctedTimestamps: {}, babyNameDecisions: {} });
                setAuthorizeImport(false);
                setImportPreview(null);
              }
            }}
          />
          {importFileNames.length > 0 && (
            <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
              {importFileNames.join(', ')} · SHA-256 <code>{importSourceHash.slice(0, 12)}</code>
            </p>
          )}
          <input
            id="imp-pass"
            type="password"
            value={importPass}
            onChange={(e) => setImportPass(e.target.value)}
            placeholder={t('parity_import_password')}
            style={{ marginTop: 6 }}
          />
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn" disabled={importFiles.length === 0} onClick={() => runPreviewWithResolutions(resolutionState)}>
              {t('parity_import_preview')}
            </button>
          </div>

          {importPreview && (
            <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: 'var(--surface-2)' }}>
              <p className="muted" style={{ margin: '0 0 8px' }}>
                {t('parity_preview_counts', { babies: importPreview.counts.babies, records: importPreview.counts.totalRecords, issues: importPreview.blockingIssues.length })}
              </p>
              {importPreview.universalMeta && (
                <div style={{ marginBottom: 10, fontSize: 12 }}>
                  <p className="muted" style={{ margin: '0 0 4px' }}>
                    Format: <b>{importPreview.universalMeta.sourceFormat}</b> · Duplicates excluded: <b>{(importPreview.universalMeta.reconciliation?.skippedDuplicates?.entries || 0) + (importPreview.universalMeta.reconciliation?.skippedDuplicates?.measures || 0) + (importPreview.universalMeta.reconciliation?.skippedDuplicates?.appointments || 0)}</b> · Conflicts: <b>{importPreview.universalMeta.reconciliation?.conflicts?.length || 0}</b> · Invalid rows: <b>{importPreview.universalMeta.invalidRows?.length || 0}</b>
                  </p>
                  {Array.isArray(importPreview.universalMeta.perFileSummaries) && importPreview.universalMeta.perFileSummaries.length > 0 && (
                    <ul className="timeline" data-testid="per-file-summary" style={{ margin: '6px 0' }}>
                      {importPreview.universalMeta.perFileSummaries.map((pf: any) => (
                        <li key={`${pf.name}-${pf.sha256}`} className="timeline-item" style={{ background: 'var(--surface)', fontSize: 12 }}>
                          <span>
                            <b>{pf.name}</b> ({pf.format}) · <code>{String(pf.sha256).slice(0, 8)}</code>
                            {pf.isReferenceOnly
                              ? ' · reference only'
                              : ` · +${pf.entries + pf.measures + pf.appointments + pf.observations} records, ${pf.rejectedRows} rejected, ${pf.conflicts} conflicts`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {(importPreview.universalMeta.unresolvedBabies || []).map((sb: any) => (
                    <div key={sb.name} className="row" style={{ gap: 8, marginTop: 6, alignItems: 'center' }}>
                      <span>
                        {locale === 'pt-PT' ? 'Associar bebé de origem' : locale === 'es-ES' ? 'Asociar bebé de origen' : 'Map source baby'} <b>{sb.name}</b> →
                      </span>
                      <select
                        value={explicitBabyMapping[sb.name] || ''}
                        onChange={(e) => {
                          const nextMap = { ...explicitBabyMapping, [sb.name]: e.target.value };
                          setExplicitBabyMapping(nextMap);
                          runPreviewWithResolutions(resolutionState, nextMap);
                        }}
                      >
                        <option value="">
                          {locale === 'pt-PT' ? 'Selecionar bebé de destino…' : locale === 'es-ES' ? 'Seleccionar bebé de destino…' : 'Select target baby…'}
                        </option>
                        {babies.map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    </div>
                  ))}
                  {(importPreview.universalMeta.warnings || []).map((w: string, i: number) => (
                    <p key={i} className="muted" style={{ margin: '4px 0 0', color: 'var(--warn, #b45309)' }}>⚠ {w}</p>
                  ))}
                </div>
              )}

              {/* Concrete record-specific resolution inputs (never mere acknowledgement) */}
              {importPreview.warnings.filter((w: any) => w.severity !== 'info').length > 0 && (
                <ul className="timeline" style={{ marginBottom: 10 }}>
                  {importPreview.warnings
                    .filter((w: any) => w.severity !== 'info')
                    .map((w: any) => (
                      <li key={w.key} className="timeline-item" style={{ background: 'var(--surface)', flexDirection: 'column', alignItems: 'stretch' }}>
                        <span className="muted">
                          <strong>[{w.code}]</strong> ({w.collection} · {w.recordId || 'geral'}): {w.message}
                        </span>
                        {(w.code === 'MISSING_TIMEZONE' || w.code === 'AMBIGUOUS_OR_MISSING_TZ') && (
                          <input
                            type="text"
                            placeholder={t('parity_import_zone')}
                            value={resolutionState.timezoneMap[w.key] || ''}
                            onChange={(e) => applyResolutionField('timezoneMap', w.key, e.target.value)}
                          />
                        )}
                        {(w.code === 'DUPLICATE_ID' || w.code === 'INVALID_ID') && (
                          <input
                            type="text"
                            placeholder={t('parity_import_id')}
                            value={resolutionState.rekeyIds[w.key] || ''}
                            onChange={(e) => applyResolutionField('rekeyIds', w.key, e.target.value)}
                          />
                        )}
                        {w.code === 'ORPHAN_BABY_REF' && (
                          <input
                            type="text"
                            placeholder={t('parity_import_baby')}
                            value={resolutionState.reassignOrphanBaby[w.key] || ''}
                            onChange={(e) => applyResolutionField('reassignOrphanBaby', w.key, e.target.value)}
                          />
                        )}
                        {w.code === 'INVALID_TIMESTAMP' && (
                          <input
                            type="text"
                            placeholder={t('parity_import_date')}
                            value={resolutionState.correctedTimestamps[w.key] || ''}
                            onChange={(e) => applyResolutionField('correctedTimestamps', w.key, e.target.value)}
                          />
                        )}
                        {w.code === 'DUPLICATE_BABY_NAME_NOT_MERGED' && w.details?.normalizedName && (
                          <button
                            type="button"
                            className="btn"
                            onClick={async () => {
                              const next = {
                                ...resolutionState,
                                babyNameDecisions: {
                                  ...resolutionState.babyNameDecisions,
                                  [w.details.normalizedName]: { action: 'keep-distinct' },
                                },
                              };
                              setResolutionState(next);
                              await runPreviewWithResolutions(next);
                            }}
                          >
                            {t('parity_import_distinct')}
                          </button>
                        )}
                      </li>
                    ))}
                </ul>
              )}

              <p className="muted" data-testid="import-destination-confirm" style={{ fontSize: 12, margin: '6px 0' }}>
                Destination: <b>{accountLabel}</b> · <b>{familyLabel}</b> · <b>{activeBaby?.name || '—'}</b>
              </p>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" style={{ width: 'auto' }} checked={authorizeImport} onChange={(e) => setAuthorizeImport(e.target.checked)} />
                {t('parity_import_permission')}
              </label>
              <button
                type="button"
                className="btn primary"
                style={{ marginTop: 8 }}
                disabled={!authorizeImport || importPreview.requiresResolution}
                onClick={handleExecuteImport}
              >
                {t('parity_import_now')}
              </button>
            </div>
          )}
          {reconciliationReport && (
            <p className="muted" style={{ marginTop: 8 }}>
              {t('parity_reconciliation', {
                batch: reconciliationReport.batchId, expected: reconciliationReport.expectedTotal,
                imported: reconciliationReport.importedCount, resumed: reconciliationReport.skippedResumedCount,
                failed: reconciliationReport.failedCount, state: reconciliationReport.reconciled ? 'OK' : t('parity_import_pending'),
              })}
            </p>
          )}
        </div>
      </section>

      {/* 3. Local PDF / DOCX / OCR / Diary Document Import with User Review */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>{t('parity_doc_title')}</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          {t('parity_doc_privacy')}
        </p>
        <div className="field">
          <input
            type="file"
            aria-label={t('parity_doc_title')}
            accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
            disabled={docBusy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleDocFile(f);
            }}
          />
        </div>
        <div className="field">
          <textarea
            rows={3}
            value={docText}
            onChange={(e) => setDocText(e.target.value)}
            placeholder={t('parity_doc_placeholder')}
          />
        </div>
        <div className="row">
          <button
            type="button"
            className="btn"
            disabled={!docText.trim() || docBusy}
            onClick={() => setDocResult(parseLocalDocument(docText, activeBaby))}
          >
            {docBusy ? t('parity_doc_loading') : t('parity_doc_analyze')}
          </button>
        </div>
        {docResult && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 10, background: 'var(--surface-2)' }}>
            <p className="muted" style={{ margin: '0 0 8px' }}>
              {docEngine ? t('parity_doc_engine', { engine: docEngine }) : ''}
              {t('parity_doc_proposals', {
                records: docResult.proposals?.entries?.length || 0,
                measures: docResult.proposals?.measures?.length || 0,
                appointments: docResult.proposals?.appointments?.length || 0,
              })}
            </p>
            <button
              type="button"
              className="btn primary"
              disabled={!activeBaby}
              onClick={async () => {
                const applied = await onApplyDocProposals(docResult.proposals);
                setDocResult(null);
                setDocText('');
                onToast(t('parity_doc_applied', { count: applied }));
              }}
            >
              {t('parity_doc_apply')}
            </button>
          </div>
        )}
      </section>

      {/* 4. Calendar, Notifications & Quiet Hours */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>{t('pt_notifs')} ({appointments.length})</h2>
        <div className="field" style={{ display: 'grid', gap: 6 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={notifPrefs.enabled} onChange={(e) => setNotifPrefs({ ...notifPrefs, enabled: e.target.checked })} />
            {t('parity_reminder_enable')}
          </label>
          <div className="row">
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={notifPrefs.caregiverUpdates} onChange={(e) => setNotifPrefs({ ...notifPrefs, caregiverUpdates: e.target.checked })} />
              {t('parity_reminder_family')}
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={notifPrefs.feedReminders} onChange={(e) => setNotifPrefs({ ...notifPrefs, feedReminders: e.target.checked })} />
              {t('filter_feeds')}
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={notifPrefs.appointmentReminders} onChange={(e) => setNotifPrefs({ ...notifPrefs, appointmentReminders: e.target.checked })} />
              {t('parity_reminder_appt')}
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={notifPrefs.sleepReminders} onChange={(e) => setNotifPrefs({ ...notifPrefs, sleepReminders: e.target.checked })} />
              {t('sleep')}
            </label>
          </div>
          <div className="row">
            <label style={{ fontSize: 12 }}>{t('parity_reminder_quiet')}
              <input type="number" min={0} max={23} style={{ width: 64, marginLeft: 6 }} value={notifPrefs.quietStartHour ?? 22} onChange={(e) => setNotifPrefs({ ...notifPrefs, quietStartHour: Number(e.target.value) })} />
              –
              <input type="number" min={0} max={23} style={{ width: 64, marginLeft: 4 }} value={notifPrefs.quietEndHour ?? 7} onChange={(e) => setNotifPrefs({ ...notifPrefs, quietEndHour: Number(e.target.value) })} /> h
            </label>
            <button
              type="button"
              className="btn"
              onClick={() => {
                try { localStorage.setItem('nurture-notif-prefs', JSON.stringify(notifPrefs)); } catch {}
                const msg = t('parity_reminder_saved');
                setToolMsg(msg);
                onToast(msg);
              }}
            >
              {t('pt_save_prefs')}
            </button>
          </div>
        </div>
        <div className="row" style={{ marginBottom: 8 }}>
          <button type="button" className="btn" disabled={!appointments.length} onClick={() => exportCalendarIcs(appointments, activeBaby?.name || 'bebe').then(() => onToast(t('parity_calendar_done')))}>
            {t('parity_calendar_export')}
          </button>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              const res = await Platform.scheduleLocalNotification({
                title: t('parity_test_push_title'),
                body: t('parity_test_push_body'),
              });
              const msg = res.deliveryMode === 'scheduled-native'
                ? t('parity_test_push_native')
                : res.deliveryMode === 'immediate-browser-preview'
                  ? t('parity_test_push_immediate')
                  : t('parity_test_push_denied');
              setToolMsg(msg);
              onToast(msg);
            }}
          >
            {t('parity_test_push_button')}
          </button>
        </div>
        <p className="muted" style={{ margin: '0 0 4px', fontSize: 12 }}>
          {locale === 'en'
            ? 'Saves local reminder preferences and tests an immediate device notification when permitted; automatic background OS scheduling is not yet enabled.'
            : locale === 'es-ES'
              ? 'Guarda las preferencias locales y prueba una notificación inmediata cuando esté permitida; la programación automática en segundo plano aún no está activa.'
              : 'Guarda preferências locais e testa uma notificação imediata quando permitida; o agendamento automático em segundo plano ainda não está ativo.'}
        </p>
        <p className="muted" style={{ margin: 0 }}>
          {t('parity_independent_alarm')}
        </p>
      </section>

      {/* 5. Local Knowledge Guide */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>{t('parity_guide_title')}</h2>
        <div className="field">
          <input
            type="text"
            value={knowledgeQuery}
            onChange={(e) => setKnowledgeQuery(e.target.value)}
            placeholder={t('parity_guide_search')}
          />
        </div>
        <ul className="timeline">
          {knowledgeTopics.map((t: any, i: number) => (
            <li key={t.id || i} className="timeline-item">
              <div>
                <div className="timeline-title">{t.title}</div>
                <div className="timeline-meta">{t.summary || t.body?.slice(0, 120)}</div>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* 6. Private Beta Privacy, Retention, Entitlements & PWA */}
      <section className="card">
        <div className="card-head">
          <h2 className="card-title">{t('pt_privacy')}</h2>
          <span className="pill">v{Version.APP_VERSION} · {entitlements.edition}</span>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          {t('parity_privacy_beta')}{' '}
          <a href="../privacy/" target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>{t('parity_privacy_link')}</a>.
        </p>
        <div className="row" style={{ marginBottom: 10 }}>
          <select
            aria-label={t('parity_retention_label')}
            style={{ maxWidth: 220 }}
            value={retentionDays}
            onChange={(e) => setRetentionDays(e.target.value)}
          >
            <option value="">{t('parity_retention_none')}</option>
            <option value="365">{t('parity_retention_365')}</option>
            <option value="730">{t('parity_retention_730')}</option>
          </select>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              try { localStorage.setItem('nurture-retention-days', retentionDays); } catch {}
              await onSavePrivacyPrefs({
                retentionDays: retentionDays ? Number(retentionDays) : null,
                consentVersion: 'v4.9-draft-1',
              });
              onToast(t('parity_privacy_saved'));
            }}
          >
            {t('pt_save_prefs')}
          </button>
        </div>
        <div className="row" style={{ marginBottom: 10 }}>
          {installPrompt && (
            <button type="button" className="btn primary" onClick={async () => { await installPrompt.prompt(); onToast(t('parity_install_started')); }}>
              {t('parity_install_button')}
            </button>
          )}
          {swUpdateReady && (
            <button type="button" className="btn primary" onClick={onApplySwUpdate}>
              {t('parity_update_button')}
            </button>
          )}
          <button
            type="button"
            className="btn danger"
            onClick={async () => {
              if (!window.confirm(t('parity_clear_confirm'))) return;
              try {
                await onClearLocalDeviceData();
                onToast(t('parity_clear_done'));
              } catch (error) {
                setToolMsg(error instanceof Error ? error.message : t('parity_clear_error'));
              }
            }}
          >
            {t('parity_clear_button')}
          </button>
          {isCloudSignedIn && (
            <button
              type="button"
              className="btn danger"
              onClick={async () => {
                if (!window.confirm(t('parity_cloud_remove_confirm'))) return;
                try {
                  await onDeleteCloudAccountData();
                  onToast(t('parity_cloud_remove_done'));
                } catch (err) {
                  setToolMsg(err instanceof Error ? err.message : t('parity_cloud_remove_error'));
                }
              }}
            >
              {t('parity_cloud_remove_button')}
            </button>
          )}
        </div>
        <p className="muted" style={{ margin: 0 }}>
          {t('parity_install_help')}
        </p>
      </section>

      {toolMsg && <p className="muted" role="alert" data-testid="parity-tool-msg">{toolMsg}</p>}
    </>
  );
};
