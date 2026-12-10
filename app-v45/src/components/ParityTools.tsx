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
  onApplySwUpdate: () => void;
  onImportAuthorizedPlan: (plan: any) => Promise<number>;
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
  onApplySwUpdate,
  onImportAuthorizedPlan,
  onToast,
}) => {
  const [reportDays, setReportDays] = useState<number | null>(14);
  const [vaultPass, setVaultPass] = useState('');
  const [importPass, setImportPass] = useState('');
  const [importText, setImportText] = useState('');
  const [resolveAmbiguities, setResolveAmbiguities] = useState(false);
  const [authorizeImport, setAuthorizeImport] = useState(false);
  const [importPreview, setImportPreview] = useState<any>(null);
  const [docText, setDocText] = useState('');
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

  async function handlePreviewBackup() {
    try {
      const prev = await previewLegacyBackupImport(importText, importPass, resolveAmbiguities);
      setImportPreview(prev);
      setToolMsg(`Pré-visualização: ${prev.counts.babies} bebé(s), ${prev.counts.totalRecords} registo(s), ${prev.warnings.length} aviso(s).`);
    } catch (err) {
      setToolMsg(err instanceof Error ? err.message : 'Backup inválido ou palavra-passe incorreta.');
    }
  }

  async function handleExecuteImport() {
    if (!importPreview || !authorizeImport) return;
    if (importPreview.requiresResolution) {
      setToolMsg('Resolve primeiro as ambiguidades sinalizadas antes de importar.');
      return;
    }
    const count = await onImportAuthorizedPlan(importPreview.plan);
    setImportPreview(null);
    setAuthorizeImport(false);
    setImportText('');
    onToast(`${count} registo(s) importados com segurança.`);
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

      {/* 2. Encrypted & JSON Backups + Legacy Migration */}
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
              if (f) setImportText(await f.text());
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
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={resolveAmbiguities} onChange={(e) => setResolveAmbiguities(e.target.checked)} />
            Confirmar resolução explícita de fusos horários, IDs provisórios e perfis com nome repetido (sem fusão silenciosa).
          </label>
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn" disabled={!importText} onClick={handlePreviewBackup}>Pré-visualizar migração</button>
          </div>
          {importPreview && (
            <div style={{ marginTop: 10, padding: 10, borderRadius: 10, background: 'var(--surface-2)' }}>
              <p className="muted" style={{ margin: '0 0 6px' }}>
                {importPreview.counts.babies} bebé(s) · {importPreview.counts.totalRecords} registo(s) · {importPreview.warnings.length} aviso(s)
              </p>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" style={{ width: 'auto' }} checked={authorizeImport} onChange={(e) => setAuthorizeImport(e.target.checked)} />
                Autorizo explicitamente importar estes registos (os ficheiros originais não são alterados).
              </label>
              <button type="button" className="btn primary" style={{ marginTop: 8 }} disabled={!authorizeImport || importPreview.requiresResolution} onClick={handleExecuteImport}>
                Importar agora
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 3. Local Document / Diary Import */}
      <section className="card">
        <h2 className="card-title" style={{ marginBottom: 8 }}>Importar texto / diário (local)</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Analisa notas ou diários localmente sem enviar dados para a internet. Nunca altera automaticamente o plano clínico.
        </p>
        <div className="field">
          <textarea
            rows={3}
            value={docText}
            onChange={(e) => setDocText(e.target.value)}
            placeholder="Cola notas de diário de tomas ou relatório em texto…"
          />
        </div>
        <button
          type="button"
          className="btn"
          disabled={!docText.trim()}
          onClick={() => setDocResult(parseLocalDocument(docText, activeBaby))}
        >
          Analisar texto localmente
        </button>
        {docResult && (
          <p className="muted" style={{ marginTop: 8 }}>
            Detetados: {docResult.proposals?.entries?.length || 0} registo(s), {docResult.proposals?.measures?.length || 0} medição(ões), {docResult.proposals?.appointments?.length || 0} consulta(s).
          </p>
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
                title: 'Nurture · Lembrete',
                body: 'Verifica os sinais de fome e o plano de cuidados.',
              });
              onToast(res.scheduled ? 'Lembrete local testado.' : 'Permissão de notificações não concedida.');
            }}
          >
            Testar lembrete local
          </button>
        </div>
        <p className="muted" style={{ margin: 0 }}>
          Avisos do sistema ({pushCaps.channel}) podem atrasar com ecrã bloqueado. Mantém sempre um alarme independente para as tomas.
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

      {/* 6. Install PWA & App Info */}
      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Instalar aplicação (PWA)</h2>
          <span className="pill">v{Version.APP_VERSION} · {Platform.detectPlatform()}</span>
        </div>
        <div className="row" style={{ marginBottom: 8 }}>
          {installPrompt && (
            <button
              type="button"
              className="btn primary"
              onClick={async () => {
                await installPrompt.prompt();
                onToast('Instalação iniciada.');
              }}
            >
              Instalar Nurture neste dispositivo
            </button>
          )}
          {swUpdateReady && (
            <button type="button" className="btn primary" onClick={onApplySwUpdate}>
              Atualizar para nova versão
            </button>
          )}
        </div>
        <p className="muted" style={{ margin: 0 }}>
          <strong>Android / Desktop (Chrome/Edge):</strong> usa o botão Instalar ou o menu do navegador.<br />
          <strong>iPhone / iPad (Safari):</strong> Partilhar → Adicionar ao ecrã principal.
        </p>
      </section>

      {toolMsg && <p className="muted">{toolMsg}</p>}
    </>
  );
};
