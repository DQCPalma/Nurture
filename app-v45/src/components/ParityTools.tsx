import React, { useMemo, useState } from 'react';
import Platform from '@v44/platform/adapters.js';
import Version from '@v44/version.js';
import type { BabyProfile, CareRecordItem, ThemeMode } from '../types';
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
  babies: BabyProfile[];
  records: CareRecordItem[];
  activeBaby: BabyProfile | null;
  theme: ThemeMode;
  sleepTimers: Record<string, string>;
  installPrompt: any;
  swUpdateReady: boolean;
  isCloudSignedIn: boolean;
  onApplySwUpdate: () => void;
  onImportAuthorizedPlan: (plan: any) => Promise<number>;
  onApplyDocProposals: (proposals: any) => Promise<number>;
  onClearLocalDeviceData: () => Promise<void>;
  onDeleteCloudAccountData: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const ParityTools: React.FC<ParityToolsProps> = ({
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
  onClearLocalDeviceData,
  onDeleteCloudAccountData,
  onToast,
}) => {
  const [reportDays, setReportDays] = useState<number | null>(14);
  const [vaultPass, setVaultPass] = useState('');
  const [importPass, setImportPass] = useState('');
  const [importText, setImportText] = useState('');
  const [resolvedKeys, setResolvedKeys] = useState<string[]>([]);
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

  async function runPreviewWithKeys(nextKeys: string[]) {
    try {
      const prev = await previewLegacyBackupImport(importText, importPass, nextKeys);
      setImportPreview(prev);
      setToolMsg(
        `Pré-visualização: ${prev.counts.babies} bebé(s), ${prev.counts.totalRecords} registo(s), ${prev.blockingIssues.length} pendência(s) por resolver.`
      );
    } catch (err) {
      setToolMsg(err instanceof Error ? err.message : 'Backup inválido ou palavra-passe incorreta.');
    }
  }

  async function toggleWarningKey(key: string) {
    const next = resolvedKeys.includes(key)
      ? resolvedKeys.filter((k) => k !== key)
      : [...resolvedKeys, key];
    setResolvedKeys(next);
    if (importText) await runPreviewWithKeys(next);
  }

  async function handleExecuteImport() {
    if (!importPreview || !authorizeImport || importPreview.requiresResolution) return;
    const count = await onImportAuthorizedPlan(importPreview.plan);
    setImportPreview(null);
    setAuthorizeImport(false);
    setResolvedKeys([]);
    setImportText('');
    onToast(`${count} registo(s) importados com segurança.`);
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
        <h2 className="card-title" style={{ marginBottom: 8 }}>Relatórios PDF &amp; CSV</h2>
        <div className="chip-group" style={{ marginBottom: 10 }}>
          {([[7, '7 dias'], [14, '14 dias'], [30, '30 dias'], [null, 'Tudo']] as const).map(([val, lbl]) => (
            <button key={lbl} type="button" className={`chip ${reportDays === val ? 'active' : ''}`} onClick={() => setReportDays(val)}>
              {lbl}
            </button>
          ))}
        </div>
        <div className="row">
          <button type="button" className="btn primary" onClick={handlePdf} disabled={!activeBaby}>Gerar relatório PDF</button>
          <button type="button" className="btn" onClick={handleCsv} disabled={!activeBaby}>Exportar CSV (Excel PT)</button>
        </div>
      </section>

      {/* 2. Encrypted & JSON Backups + Record-Specific Legacy Migration */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>Cópias de segurança &amp; Migração</h2>
        <div className="row" style={{ marginBottom: 10 }}>
          <button type="button" className="btn" onClick={() => exportPlainBackup(babies, records, activeBaby?.id || '', theme, sleepTimers).then(() => onToast('Backup JSON exportado.'))}>
            Exportar JSON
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
                  onToast('Backup encriptado (.fcbackup) exportado.');
                } catch (err) {
                  setToolMsg(err instanceof Error ? err.message : 'Erro ao encriptar backup.');
                }
              }}
            >
              Exportar encriptado
            </button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="imp-json">Importar / Migrar backup legado (JSON ou .fcbackup)</label>
          <input
            type="file"
            accept=".json,.fcbackup,application/json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                setImportText(await f.text());
                setResolvedKeys([]);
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
            <button type="button" className="btn" disabled={!importText} onClick={() => runPreviewWithKeys(resolvedKeys)}>
              Pré-visualizar migração
            </button>
          </div>

          {importPreview && (
            <div style={{ marginTop: 10, padding: 12, borderRadius: 12, background: 'var(--surface-2)' }}>
              <p className="muted" style={{ margin: '0 0 8px' }}>
                {importPreview.counts.babies} bebé(s) · {importPreview.counts.totalRecords} registo(s) ·{' '}
                <strong>{importPreview.blockingIssues.length} pendência(s) por confirmar</strong>
              </p>

              {/* Record-specific ambiguity resolution */}
              {importPreview.warnings.filter((w: any) => w.severity !== 'info').length > 0 && (
                <ul className="timeline" style={{ marginBottom: 10 }}>
                  {importPreview.warnings
                    .filter((w: any) => w.severity !== 'info')
                    .map((w: any) => (
                      <li key={w.key} className="timeline-item" style={{ background: 'var(--surface)' }}>
                        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            style={{ width: 'auto', marginTop: 3 }}
                            checked={resolvedKeys.includes(w.key)}
                            onChange={() => toggleWarningKey(w.key)}
                          />
                          <span className="muted">
                            <strong>[{w.code}]</strong> ({w.collection} · {w.recordId || 'geral'}): {w.message}
                          </span>
                        </label>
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
                Importar agora
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 3. Local PDF / DOCX / OCR / Diary Document Import with User Review */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>Importar documentos (PDF, DOCX, foto OCR, texto)</h2>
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
            {docBusy ? 'A ler ficheiro localmente…' : 'Analisar texto'}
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
              Aplicar propostas revistas
            </button>
          </div>
        )}
      </section>

      {/* 4. Calendar, Appointments & Reminders */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>Calendário &amp; Lembretes ({appointments.length})</h2>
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
                body: 'Verifica os sinais de fome e o plano de cuidados.',
              });
              if (res.deliveryMode === 'scheduled-native') {
                onToast('Lembrete nativo agendado neste dispositivo.');
              } else if (res.deliveryMode === 'immediate-browser-preview') {
                onToast('Aviso imediato do navegador mostrado (não agenda alarmes futuros).');
              } else {
                onToast('Permissão de notificações não concedida.');
              }
            }}
          >
            Testar aviso do navegador
          </button>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Notificações push familiares: <strong>não ativas nesta beta</strong> ({pushCaps.liveDeliveryVerified ? 'verificado' : 'em validação'}).
          No navegador, os avisos são apenas imediatos — mantém sempre um alarme independente para as tomas.
        </p>
      </section>

      {/* 5. Local Knowledge Guide */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>Guia educativo local</h2>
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

      {/* 6. Private Beta Privacy, Data Control & PWA */}
      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Privacidade, Dados &amp; Instalação (PWA)</h2>
          <span className="pill">v{Version.APP_VERSION} · {Platform.detectPlatform()}</span>
        </div>
        <p className="muted" style={{ marginTop: 0 }}>
          Beta privada: acesso cloud restrito a utilizadores autorizados; modo local sempre disponível sem conta.
          Conteúdo educativo e não diagnóstico.{' '}
          <a href="../privacy/" target="_blank" rel="noreferrer" style={{ color: 'var(--accent)' }}>Política de privacidade</a>.
        </p>
        <div className="row" style={{ marginBottom: 10 }}>
          {installPrompt && (
            <button type="button" className="btn primary" onClick={async () => { await installPrompt.prompt(); onToast('Instalação iniciada.'); }}>
              Instalar Nurture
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
              await onClearLocalDeviceData();
              onToast('Dados locais deste dispositivo eliminados.');
            }}
          >
            Eliminar dados locais
          </button>
          {isCloudSignedIn && (
            <button
              type="button"
              className="btn danger"
              onClick={async () => {
                if (!window.confirm('Revogar o teu acesso familiar e apagar o teu perfil/metadados cloud?')) return;
                await onDeleteCloudAccountData();
                onToast('Perfil e metadados cloud removidos.');
              }}
            >
              Apagar dados da minha conta cloud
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
