import React, { useMemo, useState } from 'react';
import AICompanion from '@v44/companion/aiCompanionEngine.js';
import Proactive from '@v44/companion/proactiveEngine.js';
import type { BabyProfile, CareRecordItem } from '../types';

const SUMMARY_KINDS = [
  'morning',
  'evening',
  '24h',
  '7day',
  'weeklyDevelopment',
  'caregiverHandover',
  'pediatricAppointment',
] as const;

export function CompanionHub({
  activeBaby,
  records,
  locale = 'en',
}: {
  activeBaby: BabyProfile | null;
  records: CareRecordItem[];
  locale?: string;
}) {
  const [question, setQuestion] = useState('');
  const [chatLog, setChatLog] = useState<Array<{ q: string; a: string; status: string; sources: any[] }>>([]);
  const [summaryKind, setSummaryKind] = useState<string>('24h');
  const [quietEnabled, setQuietEnabled] = useState<boolean>(() => {
    try { return JSON.parse(localStorage.getItem('nurture-proactive-state-v1') || '{}').quietEnabled ?? true; } catch { return true; }
  });
  const [ackKeys, setAckKeys] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('nurture-proactive-state-v1') || '{}').ackKeys || []; } catch { return []; }
  });
  const [snoozedUntil, setSnoozedUntil] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem('nurture-proactive-state-v1') || '{}').snoozedUntil || {}; } catch { return {}; }
  });

  React.useEffect(() => {
    try {
      localStorage.setItem('nurture-proactive-state-v1', JSON.stringify({ quietEnabled, ackKeys, snoozedUntil }));
    } catch {}
  }, [quietEnabled, ackKeys, snoozedUntil]);

  const context = useMemo(
    () => AICompanion.buildBabyContext({ baby: activeBaby, records, now: new Date() }),
    [activeBaby, records]
  );

  const summary = useMemo(
    () => AICompanion.generateSummary(summaryKind, context, locale),
    [summaryKind, context, locale]
  );

  const proactive = useMemo(
    () =>
      Proactive.analyzeProactiveSignals({
        baby: activeBaby,
        records,
        prefs: { quietHoursEnabled: quietEnabled, quietStart: 22, quietEnd: 7 },
        acknowledgedKeys: ackKeys,
        snoozedUntil,
        locale,
        now: new Date(),
      }),
    [activeBaby, records, quietEnabled, ackKeys, snoozedUntil, locale]
  );

  function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    const res = AICompanion.answerQuestion({ question: q, context, locale });
    setChatLog((prev) => [{ q, a: res.answer, status: res.status, sources: res.sources || [] }, ...prev]);
    setQuestion('');
  }

  const isPt = String(locale).startsWith('pt');
  const isEs = String(locale).startsWith('es');
  const summaryLabel = (k: string) => ({
    morning: isPt ? 'Manhã' : isEs ? 'Mañana' : 'Morning',
    evening: isPt ? 'Fim do dia' : isEs ? 'Noche' : 'Evening',
    '24h': '24h',
    '7day': isPt ? '7 dias' : isEs ? '7 días' : '7 days',
    weeklyDevelopment: isPt ? 'Desenvolvimento' : isEs ? 'Desarrollo' : 'Development',
    caregiverHandover: isPt ? 'Passagem de turno' : isEs ? 'Relevo' : 'Handover',
    pediatricAppointment: isPt ? 'Consulta pediatria' : isEs ? 'Cita pediatría' : 'Pediatric visit',
  }[k] || k);
  const priorityLabel = (p: string) => ({
    high: isPt || isEs ? 'Importante' : 'Important',
    medium: isPt ? 'Lembrete' : isEs ? 'Recordatorio' : 'Reminder',
    low: 'Info',
  }[p] || 'Info');

  return (
    <section className="card" aria-label="Nurture Local Companion" data-testid="companion-hub">
      <div className="cardhead">
        <h2>{isPt ? 'Assistente Local' : isEs ? 'Asistente Local' : 'Local Companion'}</h2>
        <span className="pill">{isPt ? 'Regras locais (sem IA externa)' : isEs ? 'Reglas locales (sin IA externa)' : 'Local rules (no external AI)'}</span>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 4 }} data-testid="companion-emergency-banner">
        {isPt
          ? 'Este assistente local apenas lê registos guardados e não deteta emergências. Se o bebé parecer doente ou em perigo, liga para o 112 ou SNS 24 (808 24 24 24).'
          : isEs
            ? 'Este asistente local solo lee registros guardados y no detecta emergencias. Si el bebé parece enfermo o en peligro, llama al 112 o a urgencias.'
            : 'This local assistant only reads recorded logs and cannot recognize emergencies. If the baby seems unwell or in danger, call 112 / 911 or your local emergency services.'}
      </p>

      <div style={{ marginTop: 12 }}>
        <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>{isPt ? 'Resumos estruturados' : isEs ? 'Resúmenes estructurados' : 'Structured Summaries'}</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {SUMMARY_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={`btn ${summaryKind === k ? 'primary' : ''}`}
              style={{ fontSize: 12, padding: '6px 10px' }}
              onClick={() => setSummaryKind(k)}
            >
              {summaryLabel(k)}
            </button>
          ))}
        </div>
        <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-2)', fontSize: 13 }}>
          <p style={{ margin: '0 0 6px' }}><b>{summary.headline}</b></p>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>{summary.escalationNote}</p>
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>{isPt ? 'Perguntas sobre registos' : isEs ? 'Preguntas sobre registros' : 'Record Q&A'}</h3>
        <form onSubmit={handleAsk} className="row" style={{ gap: 8 }}>
          <input
            type="text"
            aria-label={isPt ? 'Perguntar ao assistente local' : isEs ? 'Preguntar al asistente local' : 'Ask local companion'}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={isPt ? 'Pergunta sobre tomas, sono, crescimento ou consultas…' : isEs ? 'Pregunta sobre tomas, sueño, crecimiento o citas…' : 'Ask about feeding, sleep, growth, or appointments…'}
            style={{ flex: 1 }}
          />
          <button type="submit" className="btn primary">{isPt ? 'Perguntar' : isEs ? 'Preguntar' : 'Ask'}</button>
        </form>
        {chatLog.map((item, idx) => (
          <div key={idx} style={{ marginTop: 8, padding: 10, borderRadius: 10, background: 'var(--surface-2)', fontSize: 13 }}>
            <p style={{ margin: '0 0 4px' }}><b>Q:</b> {item.q}</p>
            <p style={{ margin: '0 0 4px' }}><b>A:</b> {item.a}</p>
            {item.sources.length > 0 && (
              <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                {isPt ? 'Fontes' : isEs ? 'Fuentes' : 'Sources'}: {item.sources.map((s: any) => s.source || s.id).join(' · ')}
              </p>
            )}
          </div>
        ))}
      </div>

      <div style={{ marginTop: 14 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>{isPt ? 'Padrões e lembretes' : isEs ? 'Patrones y recordatorios' : 'Patterns & Reminders'}</h3>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={quietEnabled} onChange={(e) => setQuietEnabled(e.target.checked)} style={{ width: 'auto' }} />
            {isPt ? 'Horas de silêncio (22:00–07:00)' : isEs ? 'Horas de silencio (22:00–07:00)' : 'Quiet hours (22:00–07:00)'}
          </label>
        </div>
        {proactive.signals.length === 0 ? (
          <p className="muted" style={{ fontSize: 12 }}>{isPt ? 'Sem lembretes ativos.' : isEs ? 'Sin recordatorios activos.' : 'No active reminders.'}</p>
        ) : (
          proactive.signals.map((sig: any) => (
            <div key={sig.dedupKey} style={{ marginTop: 6, padding: 10, borderRadius: 10, background: 'var(--surface-2)', fontSize: 13 }}>
              <p style={{ margin: '0 0 4px' }}>
                <b>[{priorityLabel(sig.priority)}]</b> {sig.title} {sig.suppressedByQuietHours ? (isPt ? '(em silêncio)' : isEs ? '(en silencio)' : '(quiet hours)') : ''}
              </p>
              <p className="muted" style={{ margin: '0 0 6px', fontSize: 11 }}>{sig.disclaimer}</p>
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ fontSize: 12, padding: '4px 10px' }}
                  onClick={() => setSnoozedUntil((prev) => ({ ...prev, [sig.dedupKey]: new Date(Date.now() + 3600000).toISOString() }))}
                >
                  {isPt ? 'Adiar 1h' : isEs ? 'Posponer 1h' : 'Snooze 1h'}
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ fontSize: 12, padding: '4px 10px' }}
                  onClick={() => setAckKeys((prev) => [...prev, sig.dedupKey])}
                >
                  {isPt ? 'Confirmar' : isEs ? 'Confirmar' : 'Acknowledge'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
