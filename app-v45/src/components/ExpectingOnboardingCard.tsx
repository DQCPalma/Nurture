import React, { useState } from 'react';

export function ExpectingOnboardingCard({ onSelectDueDate }: { onSelectDueDate?: (dueDate: string) => void }) {
  const [expecting, setExpecting] = useState(false);
  const [dueDate, setDueDate] = useState('');
  const [saved, setSaved] = useState(false);

  return (
    <section className="card" aria-label="Expecting Parent Onboarding" style={{ marginTop: 12 }}>
      <div className="cardhead">
        <h2>Expecting a Baby (Preparation Mode)</h2>
        <span className="pill">Local-First</span>
      </div>
      <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>
        Prepare your family workspace before birth: set an estimated due date, review hospital-bag &amp; safe-sleep checklists, and switch seamlessly to daily logging when baby arrives.
      </p>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 13 }}>
        <input
          type="checkbox"
          aria-label="Enable expecting parent mode"
          checked={expecting}
          onChange={(e) => { setExpecting(e.target.checked); setSaved(false); }}
          style={{ width: 'auto' }}
        />
        I am expecting a baby
      </label>
      {expecting && (
        <div style={{ marginTop: 10 }}>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <label htmlFor="expecting-due-date" style={{ fontSize: 12 }}>Estimated due date:</label>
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
              Save preparation plan
            </button>
          </div>
          {saved && (
            <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>
              Expecting preparation saved for due date <b>{dueDate}</b> (stored locally).
            </p>
          )}
        </div>
      )}
    </section>
  );
}
