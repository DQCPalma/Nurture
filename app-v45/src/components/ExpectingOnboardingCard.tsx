import React, { useState } from 'react';

export function ExpectingOnboardingCard({
  onSelectDueDate,
  locale = 'en',
}: {
  onSelectDueDate?: (dueDate: string) => void;
  locale?: string;
}) {
  const [expecting, setExpecting] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const [saved, setSaved] = useState(false);
  const isPt = String(locale).startsWith('pt');
  const isEs = String(locale).startsWith('es');

  return (
    <section
      className="card"
      data-testid="expecting-onboarding-card"
      aria-label={isPt ? 'Preparação para pais à espera' : isEs ? 'Preparación para futuros padres' : 'Expecting Parent Onboarding'}
      style={{ marginTop: 12 }}
    >
      <div className="cardhead">
        <h2>{isPt ? 'À espera de bebé (Modo Preparação)' : isEs ? 'Esperando un bebé (Modo Preparación)' : 'Expecting a Baby (Preparation Mode)'}</h2>
        <span className="pill">{isPt ? 'Local primeiro' : isEs ? 'Local primero' : 'Local-First'}</span>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
        {isPt
          ? 'Prepara o espaço da família antes do nascimento: define a data prevista do parto e muda facilmente para o registo diário quando o bebé nascer.'
          : isEs
            ? 'Prepara el espacio familiar antes del nacimiento: define la fecha prevista de parto y pasa fácilmente al registro diario cuando nazca el bebé.'
            : 'Prepare your family workspace before birth: set an estimated due date and switch seamlessly to daily logging when baby arrives.'}
      </p>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13 }}>
        <input
          type="checkbox"
          aria-label={isPt ? 'Ativar modo à espera de bebé' : isEs ? 'Activar modo esperando un bebé' : 'Enable expecting parent mode'}
          checked={expecting}
          onChange={(e) => { setExpecting(e.target.checked); setSaved(false); }}
          style={{ width: 'auto' }}
        />
        {isPt ? 'Estou à espera de bebé' : isEs ? 'Estoy esperando un bebé' : 'I am expecting a baby'}
      </label>
      {expecting && (
        <div style={{ marginTop: 10 }}>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <label htmlFor="expecting-due-date" style={{ fontSize: 12 }}>
              {isPt ? 'Data prevista do parto:' : isEs ? 'Fecha prevista de parto:' : 'Estimated due date:'}
            </label>
            <input
              id="expecting-due-date"
              type="date"
              value={dueDate}
              onChange={(e) => { setDueDate(e.target.value); setSaved(false); }}
            />
            <button
              type="button"
              className="btn primary"
              disabled={!dueDate}
              onClick={() => {
                try { localStorage.setItem('nurture-expecting-due-date', dueDate); } catch {}
                setSaved(true);
                onSelectDueDate?.(dueDate);
              }}
            >
              {isPt ? 'Guardar plano de preparação' : isEs ? 'Guardar plan de preparación' : 'Save preparation plan'}
            </button>
          </div>
          {saved && (
            <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
              {isPt
                ? <>Preparação guardada para a data prevista <b>{dueDate}</b> (guardado localmente).</>
                : isEs
                  ? <>Preparación guardada para la fecha prevista <b>{dueDate}</b> (guardado localmente).</>
                  : <>Expecting preparation saved for due date <b>{dueDate}</b> (stored locally).</>}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
