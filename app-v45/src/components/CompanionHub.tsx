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
    () => AICompanion.generateSummary(summaryKind, context),
    [summaryKind, context]
  );

  const proactive = useMemo(
    () =>
      Proactive.analyzeProactiveSignals({
        baby: activeBaby,
        records,
        prefs: { quietHoursEnabled: quietEnabled, quietStart: 22, quietEnd: 7 },
        acknowledgedKeys: ackKeys,
        snoozedUntil,
        now: new Date(),
      }),
    [activeBaby, records, quietEnabled, ackKeys, snoozedUntil]
  );

  function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    const res = AICompanion.answerQuestion({ question: q, context, locale });
    setChatLog((prev) => [{ q, a: res.answer, status: res.status, sources: res.sources || [] }, ...prev]);
    setQuestion('');
  }

  return (
    <section className="card" aria-label="Nurture Local Companion">
      <div className="cardhead">
        <h2>Local Companion (V6.0/V6.1)</h2>
        <span className="pill">{AICompanion.ENGINE_META.honestLabel}</span>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 4 }} data-testid="companion-emergency-banner">
        {String(locale).startsWith('pt')
          ? 'Este assistente local apenas lê registos guardados e não deteta emergências. Se o bebé parecer doente ou em perigo, liga para o 112 ou SNS 24 (808 24 24 24).'
          : String(locale).startsWith('es')
            ? 'Este asistente local solo lee registros guardados y no detecta emergencias. Si el bebé parece enfermo o en peligro, llama al 112 o a urgencias.'
            : 'This local assistant only reads recorded logs and cannot recognize emergencies. If the baby seems unwell or in danger, call 112 / 911 or your local emergency services.'}
      </p>

      <div style={{ marginTop: 12 }}>
        <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>Structured Summaries</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
          {SUMMARY_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className={`btn ${summaryKind === k ? 'primary' : ''}`}
              style={{ fontSize: 12, padding: '6px 10px' }}
              onClick={() => setSummaryKind(k)}
            >
              {k}
            </button>
          ))}
        </div>
        <div style={{ padding: 10, borderRadius: 10, background: 'var(--surface-2)', fontSize: 13 }}>
          <p style={{ margin: '0 0 6px' }}><b>{summary.headline}</b></p>
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>{summary.escalationNote}</p>
        </div>
      </div>

      <div style={{ marginTop: 14 }}>
        <h3 style={{ margin: '0 0 6px', fontSize: 14 }}>Grounded Q&amp;A</h3>
        <form onSubmit={handleAsk} className="row" style={{ gap: 8 }}>
          <input
            type="text"
            aria-label="Ask local companion"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about feeding, sleep, growth, or appointments…"
            style={{ flex: 1 }}
          />
          <button type="submit" className="btn primary">Ask</button>
        </form>
        {chatLog.map((item, idx) => (
          <div key={idx} style={{ marginTop: 8, padding: 10, borderRadius: 10, background: 'var(--surface-2)', fontSize: 13 }}>
            <p style={{ margin: '0 0 4px' }}><b>Q:</b> {item.q}</p>
            <p style={{ margin: '0 0 4px' }}><b>A ({item.status}):</b> {item.a}</p>
            {item.sources.length > 0 && (
              <p className="muted" style={{ margin: 0, fontSize: 11 }}>
                Sources: {item.sources.map((s: any) => s.source || s.id).join(' · ')}
              </p>
            )}
          </div>
        ))}
      </div>

      <div style={{ marginTop: 14 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <h3 style={{ margin: 0, fontSize: 14 }}>Proactive Patterns &amp; Reminders</h3>
          <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={quietEnabled} onChange={(e) => setQuietEnabled(e.target.checked)} style={{ width: 'auto' }} />
            Quiet hours (22:00–07:00)
          </label>
        </div>
        {proactive.signals.length === 0 ? (
          <p className="muted" style={{ fontSize: 12 }}>No active proactive signals.</p>
        ) : (
          proactive.signals.map((sig: any) => (
            <div key={sig.dedupKey} style={{ marginTop: 6, padding: 10, borderRadius: 10, background: 'var(--surface-2)', fontSize: 13 }}>
              <p style={{ margin: '0 0 4px' }}>
                <b>[{sig.priority}]</b> {sig.title} {sig.suppressedByQuietHours ? '(held by quiet hours)' : ''}
              </p>
              <p className="muted" style={{ margin: '0 0 6px', fontSize: 11 }}>{sig.disclaimer}</p>
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ fontSize: 12, padding: '4px 10px' }}
                  onClick={() => setSnoozedUntil((prev) => ({ ...prev, [sig.dedupKey]: new Date(Date.now() + 3600000).toISOString() }))}
                >
                  Snooze 1h
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ fontSize: 12, padding: '4px 10px' }}
                  onClick={() => setAckKeys((prev) => [...prev, sig.dedupKey])}
                >
                  Acknowledge
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
