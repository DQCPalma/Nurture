import React, { useEffect, useState } from 'react';
import Domain from '@v44/domain/schema.js';
import type { BabyProfile, CareRecordItem, DiaperState, FeedMethod } from '../types';
import { IconClose } from './Icons';
import { toLocalDateTimeInput } from '../lib/nurtureHelpers';
import { translate, type Locale } from '../lib/i18n';

type SheetKind = 'feed' | 'diaper' | 'sleep' | 'growth' | 'health' | 'food' | 'memory' | 'appointment' | 'observation';

interface QuickLogSheetProps {
  open: boolean;
  locale: Locale;
  initialKind: SheetKind;
  editingRecord: CareRecordItem | null;
  baby: BabyProfile;
  allBabyIds: string[];
  lastFeedMl: number | null;
  lastFeedMethod: FeedMethod | null;
  sleepTimerStart: string | null;
  onStartSleepTimer: () => void;
  onClose: () => void;
  onSave: (
    record: Omit<CareRecordItem, 'id' | 'revision'>,
    existingId?: string,
    opts?: { clearSleepTimer?: boolean }
  ) => Promise<void>;
}

export const QuickLogSheet: React.FC<QuickLogSheetProps> = ({
  open,
  locale,
  initialKind,
  editingRecord,
  baby,
  allBabyIds,
  lastFeedMl,
  lastFeedMethod,
  sleepTimerStart,
  onStartSleepTimer,
  onClose,
  onSave,
}) => {
  const [kind, setKind] = useState<SheetKind>(initialKind);
  const [showMoreKinds, setShowMoreKinds] = useState(false);
  const [clearSleepTimerOnSave, setClearSleepTimerOnSave] = useState(false);
  const [atInput, setAtInput] = useState(toLocalDateTimeInput());
  const [method, setMethod] = useState<FeedMethod | ''>(lastFeedMethod || '');
  const [mlText, setMlText] = useState('');
  const [diaper, setDiaper] = useState<DiaperState | ''>('');
  const [minutesText, setMinutesText] = useState('');
  const [weightText, setWeightText] = useState('');
  const [lengthText, setLengthText] = useState('');
  const [headText, setHeadText] = useState('');
  const [posture, setPosture] = useState<'' | 'recumbent' | 'standing'>('');
  const [tempText, setTempText] = useState('');
  const [titleText, setTitleText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const t = (k: string) => translate(locale, k);

  useEffect(() => {
    if (!open) return;
    setError('');
    setClearSleepTimerOnSave(false);
    setPosture(editingRecord?.length_posture || '');
    if (editingRecord) {
      setKind(editingRecord.type as SheetKind);
      setShowMoreKinds(['growth', 'health', 'food', 'memory', 'appointment', 'observation'].includes(editingRecord.type));
      setAtInput(toLocalDateTimeInput(new Date(editingRecord.at)));
      setMethod(editingRecord.method || '');
      setMlText(editingRecord.ml != null ? String(editingRecord.ml) : '');
      setDiaper(editingRecord.diaper || '');
      setMinutesText(editingRecord.minutes != null ? String(editingRecord.minutes) : '');
      setWeightText(editingRecord.weight_g != null ? String(editingRecord.weight_g) : '');
      setLengthText(editingRecord.length_cm != null ? String(editingRecord.length_cm) : '');
      setHeadText(editingRecord.head_cm != null ? String(editingRecord.head_cm) : '');
      setTempText(editingRecord.temperature != null ? String(editingRecord.temperature) : '');
      setTitleText(editingRecord.title || '');
      setNoteText(editingRecord.note || '');
    } else {
      setKind(initialKind);
      setShowMoreKinds(['growth', 'health', 'food', 'memory', 'appointment', 'observation'].includes(initialKind));
      setAtInput(toLocalDateTimeInput(new Date()));
      setMethod(lastFeedMethod || '');
      // Never invent a 100 ml default or fictitious sleep duration
      setMlText('');
      setDiaper(initialKind === 'diaper' ? 'wet' : '');
      setMinutesText('');
      setWeightText('');
      setLengthText('');
      setHeadText('');
      setTempText('');
      setTitleText('');
      setNoteText('');
    }
  }, [open, initialKind, editingRecord, baby.feeding, lastFeedMethod]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    const parsedDate = new Date(atInput);
    if (!atInput || Number.isNaN(parsedDate.getTime())) {
      setError(t('ql_err_date'));
      return;
    }
    const isoAt = parsedDate.toISOString();

    const mlVal = mlText.trim() !== '' ? Number(mlText) : null;
    const minVal = minutesText.trim() !== '' ? Number(minutesText) : null;
    const weightVal = weightText.trim() !== '' ? Number(weightText) : null;
    const lengthVal = lengthText.trim() !== '' ? Number(lengthText) : null;
    const headVal = headText.trim() !== '' ? Number(headText) : null;
    const tempVal = tempText.trim() !== '' ? Number(tempText) : null;

    if (kind === 'sleep' && minVal === null) {
      setError(t('ql_err_sleep'));
      return;
    }
    if (kind === 'growth' && weightVal === null && lengthVal === null && headVal === null) {
      setError(t('ql_err_growth'));
      return;
    }

    const validation = Domain.validateCareRecordInput(
      {
        baby_id: baby.id,
        recorded_at: isoAt,
        weight_g: weightVal,
        length_cm: lengthVal,
        head_cm: headVal,
        payload: { ml: mlVal, minutes: minVal, temperature: tempVal },
      },
      allBabyIds
    );
    if (!validation.valid) {
      setError(validation.errors[0]);
      return;
    }

    const collection =
      kind === 'growth'
        ? 'growth_measurements'
        : kind === 'appointment'
          ? 'appointments'
          : kind === 'observation'
            ? 'observations'
            : 'care_records';

    setSaving(true);
    try {
      await onSave(
        {
          collection,
          babyId: baby.id,
          type: kind,
          at: isoAt,
          method: kind === 'feed' ? (method || undefined) : undefined,
          ml: kind === 'feed' ? mlVal : undefined,
          minutes: kind === 'sleep' ? minVal : undefined,
          diaper: kind === 'diaper' ? (diaper || 'unknown') : kind === 'feed' && diaper ? diaper : undefined,
          weight_g: kind === 'growth' ? weightVal : undefined,
          length_cm: kind === 'growth' ? lengthVal : undefined,
          head_cm: kind === 'growth' ? headVal : undefined,
          temperature: kind === 'health' ? tempVal : undefined,
          title: kind === 'health' || kind === 'appointment' ? titleText.trim() : undefined,
          note: noteText.trim(),
          extraPayload: kind === 'growth'
            ? { ...editingRecord?.extraPayload, length_posture: lengthVal !== null && posture ? posture : null }
            : editingRecord?.extraPayload,
        },
        editingRecord?.id,
        { clearSleepTimer: kind === 'sleep' && clearSleepTimerOnSave }
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('ui_save_failed'));
    } finally {
      setSaving(false);
    }
  }

  // Does NOT clear the persisted sleep timer until the sleep record is durably saved!
  function handleStopTimer() {
    if (!sleepTimerStart) return;
    const mins = Math.max(1, Math.round((Date.now() - new Date(sleepTimerStart).getTime()) / 60000));
    setMinutesText(String(mins));
    setClearSleepTimerOnSave(true);
  }

  return (
    <div className="sheet-backdrop" role="dialog" aria-modal="true" aria-label={t('nav_quick')}>
      <div className="sheet">
        <div className="card-head">
          <h2 className="card-title">{editingRecord ? t('ql_edit') : `${t('ql_new')} · ${baby.name}`}</h2>
          <button type="button" className="btn ghost" onClick={onClose} aria-label={t('cancel')}>
            <IconClose size={20} />
          </button>
        </div>

        {!editingRecord && (
          <div style={{ marginBottom: 14 }}>
            <div className="chip-group">
              {(['feed', 'diaper', 'sleep'] as SheetKind[]).map((k) => (
                <button key={k} type="button" className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>
                  {k === 'feed' ? t('feed') : k === 'diaper' ? t('diaper') : t('sleep')}
                </button>
              ))}
              <button type="button" className="chip" onClick={() => setShowMoreKinds((v) => !v)}>
                {showMoreKinds ? t('ql_less') : t('ql_more')}
              </button>
            </div>
            {showMoreKinds && (
              <div className="chip-group" style={{ marginTop: 8 }}>
                {(['growth', 'health', 'food', 'memory', 'appointment', 'observation'] as SheetKind[]).map((k) => (
                  <button key={k} type="button" className={`chip ${kind === k ? 'active' : ''}`} onClick={() => setKind(k)}>
                    {k === 'growth'
                      ? t('filter_growth')
                      : k === 'health'
                        ? t('filter_health')
                        : k === 'food'
                          ? 'Sólidos'
                          : k === 'memory'
                            ? 'Memória'
                            : k === 'appointment'
                              ? 'Consulta'
                              : 'Observação'}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {kind === 'feed' && (
            <>
              <div className="field">
                <label>{t('ql_method')}</label>
                <div className="chip-group">
                  {(['formula', 'expressed', 'breast', 'mixed'] as FeedMethod[]).map((m) => (
                    <button key={m} type="button" className={`chip ${method === m ? 'active' : ''}`} onClick={() => setMethod(m)}>
                      {m === 'formula'
                        ? (locale === 'en' ? 'Formula' : 'Fórmula')
                        : m === 'expressed'
                          ? (locale === 'en' ? 'Expressed milk' : locale === 'es-ES' ? 'Leche materna' : 'Leite materno')
                          : m === 'breast'
                            ? (locale === 'en' ? 'Breast' : locale === 'es-ES' ? 'Pecho' : 'Peito')
                            : (locale === 'en' ? 'Mixed' : locale === 'es-ES' ? 'Mixta' : 'Misto')}
                    </button>
                  ))}
                </div>
              </div>
              <div className="field">
                <label htmlFor="ql-ml">{t('ql_qty')}</label>
                <input
                  id="ql-ml"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={1500}
                  value={mlText}
                  onChange={(e) => setMlText(e.target.value)}
                  placeholder={t('ql_qty_ph')}
                />
                {lastFeedMl !== null && (
                  <div className="row" style={{ marginTop: 6 }}>
                    <button type="button" className="chip" onClick={() => setMlText(String(lastFeedMl))}>
                      {locale === 'en' ? 'Last used' : 'Última usada'}: {lastFeedMl} ml
                    </button>
                  </div>
                )}
              </div>
              <div className="field">
                <label>{t('ql_diaper_opt')}</label>
                <div className="chip-group">
                  {([['', t('ui_dp_skip')], ['wet', t('ui_dp_wet')], ['dirty', t('ui_dp_dirty')], ['both', t('ui_dp_both')], ['unknown', t('ui_dp_not_recorded')]] as const).map(([val, lbl]) => (
                    <button key={lbl} type="button" className={`chip ${diaper === val ? 'active' : ''}`} onClick={() => setDiaper(val)}>
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {kind === 'diaper' && (
            <div className="field">
              <label>{t('ui_dp_state')}</label>
              <div className="chip-group">
                {([['wet', t('ui_dp_wet')], ['dirty', t('ui_dp_dirty')], ['both', t('ui_dp_both_long')], ['unknown', t('ui_dp_unknown')]] as const).map(([val, lbl]) => (
                  <button key={val} type="button" className={`chip ${diaper === val ? 'active' : ''}`} onClick={() => setDiaper(val)}>
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}

          {kind === 'sleep' && (
            <>
              <div className="field">
                <label>{t('ql_sleep_timer')}</label>
                <div className="row">
                  {!sleepTimerStart ? (
                    <button type="button" className="btn" onClick={onStartSleepTimer}>
                      {locale === 'en' ? 'Start sleep now' : locale === 'es-ES' ? 'Iniciar sueño ahora' : 'Iniciar sono agora'}
                    </button>
                  ) : (
                    <button type="button" className="btn primary" onClick={handleStopTimer}>
                      {locale === 'en'
                        ? `End sleep (started at ${new Date(sleepTimerStart).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })})`
                        : locale === 'es-ES'
                          ? `Finalizar sueño (iniciado a las ${new Date(sleepTimerStart).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })})`
                          : `Terminar sono (iniciado às ${new Date(sleepTimerStart).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })})`}
                    </button>
                  )}
                </div>
              </div>
              <div className="field">
                <label htmlFor="ql-min">{t('ql_sleep_manual')}</label>
                <input
                  id="ql-min"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={1440}
                  value={minutesText}
                  onChange={(e) => setMinutesText(e.target.value)}
                  placeholder={locale === 'en' ? 'e.g. 45' : locale === 'es-ES' ? 'Ej.: 45' : 'Ex.: 45'}
                />
              </div>
            </>
          )}

          {kind === 'growth' && (
            <>
              <div className="field">
                <label htmlFor="ql-w">{locale === 'en' ? 'Weight (grams)' : locale === 'es-ES' ? 'Peso (gramos)' : 'Peso (gramas)'}</label>
                <input id="ql-w" type="number" inputMode="numeric" min={300} max={30000} value={weightText} onChange={(e) => setWeightText(e.target.value)} placeholder={locale === 'en' ? 'e.g. 4850' : locale === 'es-ES' ? 'Ej.: 4850' : 'Ex.: 4850'} />
              </div>
              <div className="row">
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="ql-l">{locale === 'en' ? 'Length (cm)' : locale === 'es-ES' ? 'Longitud (cm)' : 'Comprimento (cm)'}</label>
                  <input id="ql-l" type="number" step="0.1" min={25} max={150} value={lengthText} onChange={(e) => setLengthText(e.target.value)} />
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label htmlFor="ql-h">{t('ui_head_cm')}</label>
                  <input id="ql-h" type="number" step="0.1" min={20} max={70} value={headText} onChange={(e) => setHeadText(e.target.value)} />
                </div>
              </div>
              {lengthText.trim() !== '' && (
                <div className="field">
                  <label htmlFor="ql-posture">{t('fh_posture')}</label>
                  <select id="ql-posture" value={posture} onChange={(e) => setPosture(e.target.value as '' | 'recumbent' | 'standing')}>
                    <option value="">{t('fh_posture_unknown')}</option>
                    <option value="recumbent">{t('fh_posture_recumbent')}</option>
                    <option value="standing">{t('fh_posture_standing')}</option>
                  </select>
                </div>
              )}
            </>
          )}

          {(kind === 'health' || kind === 'appointment') && (
            <div className="field">
              <label htmlFor="ql-title">
                {kind === 'appointment'
                  ? (locale === 'en' ? 'Appointment / vaccine title' : locale === 'es-ES' ? 'Título de consulta / vacuna' : 'Título da consulta / vacina')
                  : (locale === 'en' ? 'Symptom / title' : locale === 'es-ES' ? 'Síntoma / título' : 'Sintoma / título')}
              </label>
              <input
                id="ql-title"
                type="text"
                value={titleText}
                onChange={(e) => setTitleText(e.target.value)}
                placeholder={kind === 'appointment'
                  ? (locale === 'en' ? 'e.g. 2-month pediatrician' : locale === 'es-ES' ? 'Ej.: Pediatra 2 meses' : 'Ex.: Pediatra 2 meses')
                  : (locale === 'en' ? 'e.g. Temperature' : locale === 'es-ES' ? 'Ej.: Temperatura' : 'Ex.: Temperatura')}
              />
            </div>
          )}

          {kind === 'health' && (
            <div className="field">
              <label htmlFor="ql-temp">{locale === 'en' ? 'Temperature (°C — optional)' : locale === 'es-ES' ? 'Temperatura (°C — opcional)' : 'Temperatura (°C — opcional)'}</label>
              <input id="ql-temp" type="number" step="0.1" min={33} max={43} value={tempText} onChange={(e) => setTempText(e.target.value)} placeholder={locale === 'en' ? 'e.g. 36.8' : locale === 'es-ES' ? 'Ej.: 36.8' : 'Ex.: 36.8'} />
            </div>
          )}

          <div className="field">
            <label htmlFor="ql-at">{t('ql_datetime')}</label>
            <input id="ql-at" type="datetime-local" value={atInput} onChange={(e) => setAtInput(e.target.value)} required />
          </div>

          <div className="field">
            <label htmlFor="ql-note">{t('ql_note')}</label>
            <input id="ql-note" type="text" value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={locale === 'en' ? 'Short note' : locale === 'es-ES' ? 'Nota corta' : 'Observação curta'} />
          </div>

          {error && <p className="error-text" role="alert">{error}</p>}

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
            <button type="button" className="btn" onClick={onClose}>{t('cancel')}</button>
            <button type="submit" className="btn primary" disabled={saving}>
              {saving ? t('ql_saving') : editingRecord ? t('ql_save_edit') : t('ql_save')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
