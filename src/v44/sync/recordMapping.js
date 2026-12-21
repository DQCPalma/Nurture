/* Nurture V5.4 — One place that turns app records into sync payloads and back.
 *
 * The server stores typed columns plus one nested JSON `payload`. Anything else on the top-level payload is dropped
 * after a round trip, so everything structured (coordination data, length posture, milestone id) is written into the
 * nested payload and read back from there. Used by the app, the local→family transfer and the tests, so all three
 * produce exactly the same shape.
 */
(function (root) {
  'use strict';

  const COLLECTIONS = ['care_records', 'growth_measurements', 'appointments', 'observations'];
  const EXTRA_KEYS = ['coord', 'milestoneId', 'length_posture'];

  function typeOf(collection, p, nested) {
    if (collection === 'growth_measurements') return 'growth';
    if (collection === 'appointments') return 'appointment';
    if (collection === 'observations') return 'observation';
    return p.record_type || nested.type || 'feed';
  }

  /** Payload for `mutateAndEnqueue`. `rec` uses the app's CareRecordItem shape. */
  function buildRecordPayload(rec, caregiverName) {
    const extra = rec.extraPayload && typeof rec.extraPayload === 'object' ? { ...rec.extraPayload } : {};
    for (const k of Object.keys(extra)) if (extra[k] === undefined || extra[k] === null) delete extra[k];
    const col = rec.collection;
    const at = rec.at;
    return {
      baby_id: rec.babyId,
      record_type: rec.type,
      recorded_at: at,
      recorded_at_raw: at,
      measured_at: col === 'growth_measurements' ? at : undefined,
      measured_at_raw: col === 'growth_measurements' ? at : undefined,
      scheduled_at: col === 'appointments' ? at : undefined,
      scheduled_at_raw: col === 'appointments' ? at : undefined,
      observed_at: col === 'observations' ? at : undefined,
      observed_at_raw: col === 'observations' ? at : undefined,
      weight_g: rec.weight_g,
      length_cm: rec.length_cm,
      head_cm: rec.head_cm,
      title: rec.title || '',
      note: rec.note || '',
      payload: {
        ...extra,
        method: rec.method,
        ml: rec.ml,
        minutes: rec.minutes,
        diaper: rec.diaper,
        temperature: rec.temperature,
        title: rec.title,
        note: rec.note || '',
        caregiver: caregiverName != null ? caregiverName : rec.caregiver || '',
      },
    };
  }

  function readExtra(p, nested) {
    const own = nested.extraPayload || p.extraPayload;
    const out = own && typeof own === 'object' ? { ...own } : {};
    for (const k of EXTRA_KEYS) if (nested[k] != null && out[k] == null) out[k] = nested[k];
    return Object.keys(out).length ? out : undefined;
  }

  function mapBaby(b) {
    const p = b.payload || {};
    return {
      id: b.recordId,
      name: p.name || 'Bebé',
      birth: p.birth_raw || p.birth_at || '',
      sex: p.sex || 'X',
      gestation: p.gestation || p.gestation_weeks || '',
      feeding: p.feeding_mode || 'mixed',
      milk: p.milk_label || '',
      clinical: p.clinical_plan || '',
      revision: b.revision,
      familyId: p.family_id || null,
    };
  }

  function mapRecord(col, r, pending) {
    const p = r.payload || {};
    const nested = p.payload && typeof p.payload === 'object' ? p.payload : p;
    const extra = readExtra(p, nested);
    const posture = (extra && extra.length_posture) || nested.length_posture || p.length_posture || null;
    return {
      id: r.recordId,
      collection: col,
      babyId: p.baby_id || nested.babyId || '',
      type: typeOf(col, p, nested),
      at: p.recorded_at || p.recorded_at_raw || p.measured_at || p.measured_at_raw || p.scheduled_at ||
        p.scheduled_at_raw || p.observed_at || p.observed_at_raw || nested.at || '',
      method: nested.method,
      ml: nested.ml ?? null,
      minutes: nested.minutes ?? null,
      diaper: nested.diaper ?? null,
      weight_g: p.weight_g ?? nested.weight_g ?? null,
      length_cm: p.length_cm ?? nested.length_cm ?? null,
      head_cm: p.head_cm ?? nested.head_cm ?? null,
      temperature: nested.temperature ?? null,
      title: p.title ?? nested.title,
      note: p.note ?? nested.note,
      caregiver: nested.caregiver || p.caregiver || nested.source || p.source || '',
      revision: r.revision,
      extraPayload: extra,
      length_posture: posture === 'recumbent' || posture === 'standing' ? posture : null,
      familyId: p.family_id || null,
      createdBy: p.created_by || null,
      updatedBy: p.updated_by || null,
      pending: pending.has(`${col}:${r.recordId}`),
    };
  }

  function mapEngineRecords(engine) {
    const babies = (engine.getActiveRecords('babies') || []).map(mapBaby);
    const pending = new Set(engine.getPendingRecordKeys ? engine.getPendingRecordKeys() : []);
    const records = [];
    for (const col of COLLECTIONS) for (const r of engine.getActiveRecords(col) || []) records.push(mapRecord(col, r, pending));
    records.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
    return { babies, records };
  }

  const api = { COLLECTIONS, buildRecordPayload, mapEngineRecords, mapRecord, mapBaby, readExtra };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.NurtureV44 = root.NurtureV44 || {}; root.NurtureV44.RecordMapping = api; }
})(typeof window === 'undefined' ? globalThis : window);
