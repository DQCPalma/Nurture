import React, { useMemo, useState } from 'react';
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
  parseLocalDocument,
  previewLegacyBackupImport,
  searchKnowledge,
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
  onApplySwUpdate,
  onImportAuthorizedPlan,
  onApplyDocProposals,
  onSavePrivacyPrefs,
  onClearLocalDeviceData,
  onDeleteCloudAccountData,
  onToast,
}) => {
  const t = (k: string) => translate(locale, k);
  const entitlements = useMemo(() => Entitlements.createEntitlements({ edition: 'beta-free' }), []);
  const [reportDays, setReportDays] = useState<number | null>(14);
  const [vaultPass, setVaultPass] = useState('');
  const [importPass, setImportPass] = useState('');
  const [importText, setImportText] = useState('');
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
  const pushCaps = useMemo(() => Platform.getFamilyPushCapabilities(), []);

  async function handlePdf() {
    if (!activeBaby) return;
    try {
      await exportPremiumPdf(babies, records, activeBaby.id, reportDays);
      onToast('Relatório PDF exportado.');
    } catch (err) {
      setToolMsg(err instanceof Error ? err.message : 'Erro ao gerar PDF.');
    }
  }

  async function handleCsv() {
    if (!activeBaby) return;
    try {
      await exportCsvRecords(babies, records, activeBaby.id, reportDays);
      onToast('CSV exportado.');
    } catch (err) {
      setToolMsg(err instanceof Error ? err.message : 'Erro ao exportar CSV.');
    }
  }

  async function runPreviewWithResolutions(nextRes = resolutionState) {
    try {
      const prev = await previewLegacyBackupImport(importText, importPass, nextRes);
      setImportPreview(prev);
      setToolMsg(
        `Pré-visualização: ${prev.counts.babies} bebé(s), ${prev.counts.totalRecords} registo(s), ${prev.blockingIssues.length} pendência(s) por resolver.`
      );
    } catch (err) {
      setToolMsg(err instanceof Error ? err.message : 'Backup inválido ou palavra-passe incorreta.');
    }
  }

  async function applyResolutionField(
    bucket: 'timezoneMap' | 'rekeyIds' | 'reassignOrphanBaby' | 'correctedTimestamps',
    key: string,
    value: string
  ) {
    const next = { ...resolutionState, [bucket]: { ...resolutionState[bucket], [key]: value } };
    setResolutionState(next);
    if (importText) await runPreviewWithResolutions(next);
  }

  async function handleExecuteImport() {
    if (!importPreview || !authorizeImport || importPreview.requiresResolution) return;
    const report = await onImportAuthorizedPlan(importPreview);
    setReconciliationReport(report);
    if (report?.reconciled) {
      setImportPreview(null);
      setAuthorizeImport(false);
      setResolutionState({ timezoneMap: {}, rekeyIds: {}, reassignOrphanBaby: {}, correctedTimestamps: {}, babyNameDecisions: {} });
      setImportText('');
      onToast(`Migração reconciliada: ${report.importedCount} importado(s), ${report.skippedResumedCount} retomado(s).`);
    } else {
      onToast(`Migração parcial (${report?.failedCount || 0} erro(s)). Podes retomar sem duplicados.`);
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
      onToast(`Documento lido localmente (${engine}). Revê antes de aplicar.`);
    } catch (err) {
      setToolMsg(err instanceof Error ? err.message : 'Não foi possível ler o ficheiro localmente.');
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
          <label htmlFor="v-pass">Palavra-passe para backup encriptado (FCVault AES-256-GCM, mín. 12 caracteres)</label>
          <div className="row">
            <input id="v-pass" type="password" value={vaultPass} onChange={(e) => setVaultPass(e.target.value)} placeholder="Mínimo 12 caracteres" style={{ flex: 1 }} />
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
            type="file"
            accept=".json,.fcbackup,application/json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                setImportText(await f.text());
                setResolutionState({ timezoneMap: {}, rekeyIds: {}, reassignOrphanBaby: {}, correctedTimestamps: {}, babyNameDecisions: {} });
                setImportPreview(null);
              }
            }}
          />
          <input
            id="imp-pass"
            type="password"
            value={importPass}
            onChange={(e) => setImportPass(e.target.value)}
            placeholder="Palavra-passe (só se for .fcbackup encriptado)"
            style={{ marginTop: 6 }}
          />
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn" disabled={!importText} onClick={() => runPreviewWithResolutions(resolutionState)}>
              Pré-visualizar migração
            </button>
          </div>

          {importPreview && (
            <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: 'var(--surface-2)' }}>
              <p className="muted" style={{ margin: '0 0 8px' }}>
                {importPreview.counts.babies} bebé(s) · {importPreview.counts.totalRecords} registo(s) ·{' '}
                <strong>{importPreview.blockingIssues.length} pendência(s) por resolver</strong>
              </p>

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
                            placeholder="Fuso horário (ex.: Europe/Lisbon ou +00:00)"
                            value={resolutionState.timezoneMap[w.key] || ''}
                            onChange={(e) => applyResolutionField('timezoneMap', w.key, e.target.value)}
                          />
                        )}
                        {(w.code === 'DUPLICATE_ID' || w.code === 'INVALID_ID') && (
                          <input
                            type="text"
                            placeholder="Novo ID único (ex.: rec_fixed_1)"
                            value={resolutionState.rekeyIds[w.key] || ''}
                            onChange={(e) => applyResolutionField('rekeyIds', w.key, e.target.value)}
                          />
                        )}
                        {w.code === 'ORPHAN_BABY_REF' && (
                          <input
                            type="text"
                            placeholder="ID de bebé existente para associar"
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

              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" style={{ width: 'auto' }} checked={authorizeImport} onChange={(e) => setAuthorizeImport(e.target.checked)} />
                Autorizo explicitamente importar estes registos (o ficheiro original nunca é alterado).
              </label>
              <button
                type="button"
                className="btn primary"
                style={{ marginTop: 8 }}
                disabled={!authorizeImport || importPreview.requiresResolution}
                onClick={handleExecuteImport}
              >
                Importar agora (retomável)
              </button>
            </div>
          )}
          {reconciliationReport && (
            <p className="muted" style={{ marginTop: 8 }}>
              Reconciliação ({reconciliationReport.batchId}): esperados {reconciliationReport.expectedTotal} · importados {reconciliationReport.importedCount} · retomados {reconciliationReport.skippedResumedCount} · falhas {reconciliationReport.failedCount} · estado: <strong>{reconciliationReport.reconciled ? 'OK' : t('parity_import_pending')}</strong>.
            </p>
          )}
        </div>
      </section>

      {/* 3. Local PDF / DOCX / OCR / Diary Document Import with User Review */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>{t('parity_doc_title')}</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Extração e análise 100% locais no teu dispositivo. Nunca envia ficheiros para a internet nem altera o plano clínico automaticamente.
        </p>
        <div className="field">
          <input
            type="file"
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
            placeholder="Ou cola aqui notas de diário / texto clínico…"
          />
        </div>
        <div className="row">
          <button
            type="button"
            className="btn"
            disabled={!docText.trim() || docBusy}
            onClick={() => setDocResult(parseLocalDocument(docText, activeBaby))}
          >
            {docBusy ? 'A ler ficheiro localmente…' : t('parity_doc_analyze')}
          </button>
        </div>
        {docResult && (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 10, background: 'var(--surface-2)' }}>
            <p className="muted" style={{ margin: '0 0 8px' }}>
              {docEngine ? `Motor local: ${docEngine} · ` : ''}
              Propostas para revisão: <strong>{docResult.proposals?.entries?.length || 0}</strong> registo(s),{' '}
              <strong>{docResult.proposals?.measures?.length || 0}</strong> medição(ões),{' '}
              <strong>{docResult.proposals?.appointments?.length || 0}</strong> consulta(s).
            </p>
            <button
              type="button"
              className="btn primary"
              disabled={!activeBaby}
              onClick={async () => {
                const applied = await onApplyDocProposals(docResult.proposals);
                setDocResult(null);
                setDocText('');
                onToast(`${applied} proposta(s) aplicadas após a tua revisão.`);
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
            Ativar preferências de lembretes neste dispositivo (payloads genéricos, sem dados do bebé)
          </label>
          <div className="row">
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={notifPrefs.caregiverUpdates} onChange={(e) => setNotifPrefs({ ...notifPrefs, caregiverUpdates: e.target.checked })} />
              Família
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
            <label style={{ fontSize: 12 }}>Silêncio:
              <input type="number" min={0} max={23} style={{ width: 64, marginLeft: 6 }} value={notifPrefs.quietStartHour ?? 22} onChange={(e) => setNotifPrefs({ ...notifPrefs, quietStartHour: Number(e.target.value) })} />
              –
              <input type="number" min={0} max={23} style={{ width: 64, marginLeft: 4 }} value={notifPrefs.quietEndHour ?? 7} onChange={(e) => setNotifPrefs({ ...notifPrefs, quietEndHour: Number(e.target.value) })} /> h
            </label>
            <button
              type="button"
              className="btn"
              onClick={() => {
                try { localStorage.setItem('nurture-notif-prefs', JSON.stringify(notifPrefs)); } catch {}
                onToast('Preferências de notificação guardadas neste dispositivo.');
              }}
            >
              {t('pt_save_prefs')}
            </button>
          </div>
        </div>
        <div className="row" style={{ marginBottom: 8 }}>
          <button type="button" className="btn" disabled={!appointments.length} onClick={() => exportCalendarIcs(appointments, activeBaby?.name || 'bebe').then(() => onToast('Calendário (.ics) exportado.'))}>
            Exportar calendário (.ics)
          </button>
          <button
            type="button"
            className="btn"
            onClick={async () => {
              const res = await Platform.scheduleLocalNotification({
                title: 'Nurture · Aviso de teste',
                body: t('parity_test_push_body'),
              });
              if (res.deliveryMode === 'scheduled-native') {
                onToast(t('parity_test_push_native'));
              } else if (res.deliveryMode === 'immediate-browser-preview') {
                onToast('Aviso imediato do navegador mostrado (não agenda alarmes futuros).');
              } else {
                onToast('Permissão de notificações não concedida.');
              }
            }}
          >
            {t('parity_test_push_button')}
          </button>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Notificações push familiares: <strong>não ativas nesta beta</strong> ({pushCaps.liveDeliveryVerified ? 'verificado' : 'em validação'}).
          No navegador, os avisos são apenas imediatos — mantém sempre um alarme independente para as tomas.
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
            placeholder="Pesquisar (ex.: sono, fraldas, febre, leite…)"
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
          Edição gratuita ({entitlements.paymentsEnabled ? 'pago' : 'sem pagamentos'} · IA externa desativada). Consentimento: <code>v4.9-draft-1</code> (pendente revisão jurídica).{' '}
          <a href="../privacy/" target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>Política de privacidade</a>.
        </p>
        <div className="row" style={{ marginBottom: 10 }}>
          <select
            aria-label="Retenção de dados"
            style={{ maxWidth: 220 }}
            value={retentionDays}
            onChange={(e) => setRetentionDays(e.target.value)}
          >
            <option value="">Retenção: Sem limite automático</option>
            <option value="365">Retenção: 365 dias</option>
            <option value="730">Retenção: 730 dias</option>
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
              onToast('Preferências de privacidade guardadas.');
            }}
          >
            {t('pt_save_prefs')}
          </button>
        </div>
        <div className="row" style={{ marginBottom: 10 }}>
          {installPrompt && (
            <button type="button" className="btn primary" onClick={async () => { await installPrompt.prompt(); onToast('Instalação iniciada.'); }}>
              {t('parity_install_button')}
            </button>
          )}
          {swUpdateReady && (
            <button type="button" className="btn primary" onClick={onApplySwUpdate}>
              Atualizar para nova versão
            </button>
          )}
          <button
            type="button"
            className="btn danger"
            onClick={async () => {
              if (!window.confirm('Eliminar todos os dados locais guardados neste dispositivo? Faz primeiro uma cópia de segurança se precisares.')) return;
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
                if (!window.confirm('Remover o teu acesso familiar, perfil e metadados de sincronização na cloud? (Não elimina a conta de login Auth; bloqueado se fores o único proprietário de uma família.)')) return;
                try {
                  await onDeleteCloudAccountData();
                  onToast(t('parity_cloud_remove_done'));
                } catch (err) {
                  setToolMsg(err instanceof Error ? err.message : 'Transfere a propriedade da família antes de remover o acesso.');
                }
              }}
            >
              {t('parity_cloud_remove_button')}
            </button>
          )}
        </div>
        <p className="muted" style={{ margin: 0 }}>
          <strong>Android / Desktop:</strong> botão Instalar ou menu do navegador · <strong>iPhone/iPad (Safari):</strong> Partilhar → Adicionar ao ecrã principal.
        </p>
      </section>

      {toolMsg && <p className="muted">{toolMsg}</p>}
    </>
  );
};
