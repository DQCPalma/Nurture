import Intelligence from '@www/intelligence.js';
import type { BabyProfile, CareRecordItem, DiaperState, FeedMethod } from '../types';

export function makeUuid(): string {
  return globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function localDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function toLocalDateTimeInput(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${h}:${min}`;
}

// V5.0: display strings follow the UI language (set by App on every render; data values are never translated).
type HelperLocale = 'pt-PT' | 'en' | 'es-ES';
let HELPERS_LOCALE: HelperLocale = 'pt-PT';
export function setHelpersLocale(locale: HelperLocale) {
  HELPERS_LOCALE = locale === 'en' || locale === 'es-ES' ? locale : 'pt-PT';
}
const H: Record<string, [string, string, string]> = {
  age_unknown: ['Idade não registada', 'Age not recorded', 'Edad no registrada'],
  day: ['dia', 'day', 'día'], days: ['dias', 'days', 'días'],
  month: ['mês', 'month', 'mes'], months: ['meses', 'months', 'meses'], and: ['e', 'and', 'y'],
  just_now: ['agora mesmo', 'just now', 'ahora mismo'], ago: ['há', '', 'hace'], ago_suffix: ['', ' ago', ''],
  formula: ['Fórmula', 'Formula', 'Fórmula'], expressed: ['Leite materno (biberão)', 'Expressed milk (bottle)', 'Leche materna (biberón)'],
  breast: ['Peito', 'Breast', 'Pecho'], mixed: ['Misto', 'Mixed', 'Mixta'], feed: ['Toma', 'Feed', 'Toma'],
  type_not_recorded: ['Tipo não registado', 'Type not recorded', 'Tipo no registrado'],
  wet: ['Xixi', 'Wet', 'Pipí'], dirty: ['Cocó', 'Dirty', 'Caca'], both: ['Xixi e cocó', 'Wet and dirty', 'Pipí y caca'], not_recorded: ['Não registado', 'Not recorded', 'No registrado'],
  no_volume: ['Sem volume', 'No volume', 'Sin volumen'], diaper: ['Fralda', 'Diaper', 'Pañal'], sleep: ['Sono', 'Sleep', 'Sueño'],
  no_duration: ['Duração não registada', 'Duration not recorded', 'Duración no registrada'], growth: ['Crescimento', 'Growth', 'Crecimiento'],
  measurement: ['Medição', 'Measurement', 'Medición'], hc: ['PC', 'HC', 'PC'], health: ['Saúde', 'Health', 'Salud'], entry: ['Registo', 'Entry', 'Registro'],
  appointment: ['Consulta', 'Appointment', 'Cita'], scheduled: ['Agendamento', 'Scheduled', 'Programada'], observation: ['Observação', 'Observation', 'Observación'],
  handover: ['Passagem', 'Handover', 'Relevo'], handover_ack: ['Passagem lida', 'Handover read', 'Relevo leído'], task: ['Tarefa', 'Task', 'Tarea'], milestone: ['Marco observado', 'Milestone observed', 'Hito observado'],
  solid_food: ['Alimentação sólida', 'Solid food', 'Alimentación sólida'], memory: ['Memória', 'Memory', 'Recuerdo'],
  demo_mom: ['Mãe (Demo)', 'Mother (Demo)', 'Madre (Demo)'], demo_dad: ['Pai (Demo)', 'Father (Demo)', 'Padre (Demo)'],
  demo_grandma: ['Avó (Demo)', 'Grandmother (Demo)', 'Abuela (Demo)'], demo_visit: ['Consulta (Demo)', 'Clinic (Demo)', 'Consulta (Demo)'],
  demo_routine_visit: ['Consulta de rotina (Demo)', 'Routine checkup (Demo)', 'Consulta de rutina (Demo)'],
  demo_note_walk: ['Esteve bem-disposta no passeio.', 'Happy during the walk.', 'Estuvo contenta en el paseo.'],
  demo_ho_bag: ['Saco das fraldas reposto.', 'Diaper bag restocked.', 'Bolsa de pañales repuesta.'],
  demo_ho_ack: ['Passagem lida', 'Handover read', 'Relevo leído'],
  demo_ho_jacket: ['O casaco está na cadeira. Biberões lavados.', 'Jacket is on the chair. Bottles washed.', 'La chaqueta está en la silla. Biberones lavados.'],
  demo_task_diapers: ['Comprar fraldas', 'Buy diapers', 'Comprar pañales'],
  demo_task_booklet: ['Levar o boletim de saúde', 'Bring health booklet', 'Llevar cartilla de salud'],
  demo_task_laundry: ['Lavar a roupa da cama', 'Wash crib sheets', 'Lavar sábanas de la cuna'],
  demo_task_done: ['Tarefa concluída: Lavar a roupa da cama', 'Task completed: Wash crib sheets', 'Tarea completada: Lavar sábanas de la cuna'],
  sync_conflict: ['Alteração em conflito · rever', 'Conflicting change · review', 'Cambio en conflicto · revisar'],
  sync_syncing: ['A sincronizar…', 'Syncing…', 'Sincronizando…'], offline: ['Sem ligação', 'Offline', 'Sin conexión'],
  to_send: ['por enviar', 'to send', 'por enviar'], saved_locally: ['guardado localmente', 'saved locally', 'guardado localmente'],
  sync_demo: ['Demo local (cloud simulada)', 'Local demo (simulated cloud)', 'Demo local (nube simulada)'],
  sync_synced: ['Família sincronizada', 'Family synced', 'Familia sincronizada'], sync_local: ['Só neste dispositivo', 'This device only', 'Solo en este dispositivo'],
};
function h(key: string): string {
  const row = H[key];
  if (!row) return key;
  return HELPERS_LOCALE === 'en' ? row[1] : HELPERS_LOCALE === 'es-ES' ? row[2] : row[0];
}
function ago(text: string): string {
  return HELPERS_LOCALE === 'en' ? `${text}${h('ago_suffix')}` : `${h('ago')} ${text}`;
}

export function calculateCalendarAge(birthStr?: string, now: Date = new Date()): { months: number; days: number } | null {
  if (!birthStr) return null;
  const datePart = String(birthStr).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!m) {
    const fallback = new Date(birthStr);
    if (Number.isNaN(fallback.getTime())) return null;
    return calculateCalendarAge(localDateKey(fallback), now);
  }
  const by = Number(m[1]);
  const bm = Number(m[2]) - 1;
  const bd = Number(m[3]);
  const ny = now.getFullYear();
  const nm = now.getMonth();
  const nd = now.getDate();

  let months = (ny - by) * 12 + (nm - bm);
  if (months < 0) return { months: 0, days: 0 };

  const daysInMonth = (y: number, monthIdx: number) => new Date(y, monthIdx + 1, 0).getDate();
  const anchorDay = Math.min(bd, daysInMonth(ny, nm));
  if (nd < anchorDay) {
    months -= 1;
    if (months < 0) return { months: 0, days: 0 };
    const prevMonthDate = new Date(ny, nm - 1, 1);
    const py = prevMonthDate.getFullYear();
    const pm = prevMonthDate.getMonth();
    const prevAnchor = Math.min(bd, daysInMonth(py, pm));
    const days = (daysInMonth(py, pm) - prevAnchor) + nd;
    return { months, days };
  }
  return { months, days: nd - anchorDay };
}

export function formatBabyAge(birthIso: string, now: Date = new Date()): string {
  const age = calculateCalendarAge(birthIso, now);
  if (!age) return h('age_unknown');
  const { months, days } = age;
  if (months === 0) return days === 1 ? `1 ${h('day')}` : `${days} ${h('days')}`;
  const mLabel = months === 1 ? `1 ${h('month')}` : `${months} ${h('months')}`;
  if (months < 12 && days > 0) {
    const dLabel = days === 1 ? `1 ${h('day')}` : `${days} ${h('days')}`;
    return `${mLabel} ${h('and')} ${dLabel}`;
  }
  return mLabel;
}

export function formatElapsed(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (mins < 1) return h('just_now');
  if (mins < 60) return ago(`${mins} min`);
  const hh = Math.floor(mins / 60);
  const m = mins % 60;
  return ago(m > 0 ? `${hh}h ${String(m).padStart(2, '0')}m` : `${hh}h`);
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '—';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m} min`;
  return m > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

export function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString(HELPERS_LOCALE, { hour: '2-digit', minute: '2-digit' });
}

export function formatShortDate(dayKey: string): string {
  const d = new Date(`${dayKey}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dayKey;
  return d.toLocaleDateString(HELPERS_LOCALE, { day: 'numeric', month: 'short' });
}

export function methodLabel(method?: FeedMethod | string): string {
  switch (method) {
    case 'formula': return h('formula');
    case 'expressed': return h('expressed');
    case 'breast': return h('breast');
    case 'mixed': return h('mixed');
    default: return h('type_not_recorded');
  }
}

export function diaperLabel(d?: DiaperState | null): string {
  switch (d) {
    case 'wet': return h('wet');
    case 'dirty': return h('dirty');
    case 'both': return h('both');
    case 'unknown': return h('not_recorded');
    default: return '';
  }
}

export function describeRecord(r: CareRecordItem): { title: string; detail: string } {
  if (r.type === 'feed') {
    const qty = typeof r.ml === 'number' && r.ml > 0 ? `${r.ml} ml` : h('no_volume');
    const dTag = r.diaper && r.diaper !== 'unknown' ? ` · ${diaperLabel(r.diaper)}` : '';
    return { title: `${methodLabel(r.method)} · ${qty}`, detail: `${r.note || ''}${dTag}`.replace(/^ · /, '') };
  }
  if (r.type === 'diaper') {
    return { title: `${h('diaper')} · ${diaperLabel(r.diaper || 'unknown')}`, detail: r.note || '' };
  }
  if (r.type === 'sleep') {
    return { title: `${h('sleep')} · ${r.minutes ? formatDuration(r.minutes) : h('no_duration')}`, detail: r.note || '' };
  }
  if (r.type === 'growth') {
    const parts: string[] = [];
    if (r.weight_g) parts.push(`${(r.weight_g / 1000).toFixed(2)} kg`);
    if (r.length_cm) parts.push(`${r.length_cm} cm`);
    if (r.head_cm) parts.push(`${h('hc')} ${r.head_cm} cm`);
    return { title: `${h('growth')} · ${parts.join(' · ') || h('measurement')}`, detail: r.note || '' };
  }
  if (r.type === 'health') {
    const temp = r.temperature ? `${r.temperature.toFixed(1)} °C` : '';
    return { title: `${h('health')} · ${r.title || temp || h('entry')}`, detail: [temp && r.title ? temp : '', r.note || ''].filter(Boolean).join(' · ') };
  }
  if (r.type === 'appointment') {
    return { title: `${h('appointment')} · ${r.title || h('scheduled')}`, detail: r.note || '' };
  }
  if (r.type === 'observation') {
    const kind = r.extraPayload?.coord?.kind;
    if (kind || /^\[nurture:/.test(r.note || '')) return { title: h(kind === 'task_state' || !kind ? 'task' : kind), detail: (r.note || '').replace(/^\[nurture:[^\]]*\]\s?/, '') };
    const ms = /^\[milestone:[a-z0-9-]+\]\s*/i;
    if (ms.test(r.note || '')) return { title: h('milestone'), detail: (r.note || '').replace(ms, '') };
    return { title: h('observation'), detail: r.note || '' };
  }
  return { title: r.type === 'food' ? h('solid_food') : h('memory'), detail: r.note || '' };
}

export function friendlySyncLabel(status: string, pending: number, conflicts: number, isDemo: boolean): string {
  if (conflicts > 0) return h('sync_conflict');
  if (status === 'syncing') return h('sync_syncing');
  if (status === 'offline') return pending > 0 ? `${h('offline')} · ${pending} ${h('to_send')}` : `${h('offline')} · ${h('saved_locally')}`;
  if (status === 'partial') return `${pending} ${h('to_send')}`;
  if (status === 'synced-simulated' || isDemo) return h('sync_demo');
  if (status === 'synced') return h('sync_synced');
  return h('sync_local');
}

/**
 * Reuses existing www/intelligence.js WHO 2006 LMS tables (`estimate`) when sex (M/F) and term gestation (37–41w) are present.
 * Never fabricates missing values.
 */
export function computeWhoWeightPercentile(baby: BabyProfile | null, latestGrowth: CareRecordItem | null): number | null {
  if (!baby || !latestGrowth?.weight_g) return null;
  if (!Intelligence || typeof Intelligence.estimate !== 'function') return null;
  try {
    const res = Intelligence.estimate(baby, 'weight', latestGrowth.at, latestGrowth.weight_g);
    return res && typeof res.p === 'number' && Number.isFinite(res.p) ? Math.round(res.p) : null;
  } catch {
    return null;
  }
}

export function buildDailySeries(records: CareRecordItem[], days = 7) {
  const out: { day: string; label: string; feeds: number; ml: number; sleepMin: number; diapers: number }[] = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = localDateKey(d);
    const dayRecs = records.filter((r) => localDateKey(r.at) === key);
    const feeds = dayRecs.filter((r) => r.type === 'feed');
    const ml = feeds.reduce((s, r) => s + (typeof r.ml === 'number' ? r.ml : 0), 0);
    const sleepMin = dayRecs.filter((r) => r.type === 'sleep').reduce((s, r) => s + (r.minutes || 0), 0);
    const diapers = dayRecs.filter((r) => r.type === 'diaper' || (r.type === 'feed' && r.diaper && r.diaper !== 'unknown')).length;
    out.push({ day: key, label: formatShortDate(key), feeds: feeds.length, ml, sleepMin, diapers });
  }
  return out;
}

/**
 * 100% synthetic multi-baby dataset for the interactive browser demo.
 */
export function buildSyntheticDemoSeed(): { babies: BabyProfile[]; records: CareRecordItem[] } {
  const now = Date.now();
  const D = 86400000;
  const b1 = 'demo-baby-1';
  const b2 = 'demo-baby-2';

  const babies: BabyProfile[] = [
    {
      id: b1,
      name: 'Inês Demo',
      birth: new Date(now - 52 * D).toISOString().slice(0, 16),
      sex: 'F',
      gestation: '39',
      feeding: 'mixed',
      milk: 'Fórmula Exemplo 1',
      clinical: 'Plano fictício de demonstração (não clínico).',
    },
    {
      id: b2,
      name: 'Tomás Demo',
      birth: new Date(now - 95 * D).toISOString().slice(0, 16),
      sex: 'M',
      gestation: '35+2',
      feeding: 'formula',
      milk: 'Fórmula Exemplo 1',
      clinical: 'Exemplo sintético de bebé prematuro (idade corrigida).',
    },
  ];

  const records: CareRecordItem[] = [];
  let seq = 1;

  // Baby 1 (Inês Demo): 14 days of realistic mixed feeding (formula + expressed + unmeasured direct breastfeeds)
  for (let d = 13; d >= 0; d--) {
    const feedSlots = [
      { hr: 2, min: 15, method: 'breast' as FeedMethod, ml: null, minutes: 16 },
      { hr: 6, min: 10, method: 'expressed' as FeedMethod, ml: d < 5 ? 115 : 100, minutes: null },
      { hr: 9, min: 30, method: 'formula' as FeedMethod, ml: d < 5 ? 120 : 105, minutes: null },
      { hr: 13, min: 5, method: 'breast' as FeedMethod, ml: null, minutes: 18 },
      { hr: 16, min: 45, method: 'expressed' as FeedMethod, ml: d < 5 ? 115 : 100, minutes: null },
      { hr: 20, min: 30, method: 'formula' as FeedMethod, ml: d < 5 ? 125 : 110, minutes: null },
    ];
    for (const slot of feedSlots) {
      const t = new Date(now - d * D);
      t.setHours(slot.hr, slot.min, 0, 0);
      if (t.getTime() > now - 15 * 60000) continue;
      const jitter = ((d + slot.hr) % 3) * 5;
      records.push({
        id: `demo-feed-${seq++}`,
        collection: 'care_records',
        babyId: b1,
        type: 'feed',
        at: t.toISOString(),
        method: slot.method,
        ml: slot.ml !== null ? slot.ml + jitter : null,
        minutes: slot.minutes,
        diaper: slot.hr % 6 === 0 ? 'both' : 'wet',
        caregiver: slot.method === 'formula' ? h('demo_dad') : h('demo_mom'),
        note: '',
      });
    }
    // Daytime nap + nighttime stretch for realistic Sleep Intelligence demo
    const sleepSlots = [
      { hr: 10, min: 15, dur: 75 + (d % 3) * 15 },
      { hr: 14, min: 10, dur: 95 + (d % 2) * 20 },
      { hr: 21, min: 30, dur: 270 + (d % 3) * 25 },
    ];
    for (const ss of sleepSlots) {
      const st = new Date(now - d * D);
      st.setHours(ss.hr, ss.min, 0, 0);
      if (st.getTime() < now - 20 * 60000) {
        records.push({
          id: `demo-sleep-${seq++}`,
          collection: 'care_records',
          babyId: b1,
          type: 'sleep',
          at: st.toISOString(),
          minutes: ss.dur,
          caregiver: h('demo_mom'),
        });
      }
    }
  }

  // Growth measurements for Baby 1 (including birth weight at day 52 ago)
  [
    { daysAgo: 52, w: 3250, l: 49.5, h: 34.2 },
    { daysAgo: 38, w: 3680, l: 51.6, h: 35.6 },
    { daysAgo: 21, w: 4280, l: 53.8, h: 36.8 },
    { daysAgo: 3, w: 4920, l: 56.2, h: 38.1 },
  ].forEach((g) => {
    records.push({
      id: `demo-growth-${seq++}`,
      collection: 'growth_measurements',
      babyId: b1,
      type: 'growth',
      at: new Date(now - g.daysAgo * D).toISOString(),
      weight_g: g.w,
      length_cm: g.l,
      head_cm: g.h,
      caregiver: h('demo_visit'),
      note: 'Valor fictício',
    });
  });

  // Sample milestone caregiver observations (stored in standard observations collection)
  records.push({
    id: `demo-obs-ms-1`,
    collection: 'observations',
    babyId: b1,
    type: 'observation',
    at: new Date(now - 6 * D).toISOString(),
    note: '[milestone:cdc-2m-soc-1] Sorriu ao ouvir a voz pela manhã.',
    extraPayload: { milestoneId: 'cdc-2m-soc-1' },
    caregiver: h('demo_mom'),
  });
  records.push({
    id: `demo-obs-ms-2`,
    collection: 'observations',
    babyId: b1,
    type: 'observation',
    at: new Date(now - 2 * D).toISOString(),
    note: '[milestone:cdc-2m-mot-1] Levantou a cabeça durante tummy time.',
    extraPayload: { milestoneId: 'cdc-2m-mot-1' },
    caregiver: h('demo_dad'),
  });

  // Baby 2 (Tomás Demo): 14 days of formula feeding + 3 weights (demonstrates preterm corrected age & ml/kg)
  for (let d = 13; d >= 0; d--) {
    const hours = [3, 7, 11, 15, 19, 23];
    for (const hr of hours) {
      const t = new Date(now - d * D);
      t.setHours(hr, 20, 0, 0);
      if (t.getTime() > now - 15 * 60000) continue;
      records.push({
        id: `demo-b2-feed-${seq++}`,
        collection: 'care_records',
        babyId: b2,
        type: 'feed',
        at: t.toISOString(),
        method: 'formula',
        ml: 120 + ((d + hr) % 3) * 10,
        diaper: hr % 2 === 1 ? 'wet' : 'both',
        caregiver: h('demo_dad'),
      });
    }
  }
  [
    { daysAgo: 60, w: 2950, l: 48.0, h: 33.8 },
    { daysAgo: 28, w: 3920, l: 52.4, h: 36.1 },
    { daysAgo: 4, w: 4780, l: 56.0, h: 38.0 },
  ].forEach((g) => {
    records.push({
      id: `demo-b2-growth-${seq++}`,
      collection: 'growth_measurements',
      babyId: b2,
      type: 'growth',
      at: new Date(now - g.daysAgo * D).toISOString(),
      weight_g: g.w,
      length_cm: g.l,
      head_cm: g.h,
      caregiver: h('demo_visit'),
      note: 'Valor fictício',
    });
  });

  // Family coordination demo: three fictitious caregivers, one repeated feed, handovers, tasks and an appointment
  const H = 3600000;
  const iso = (offset: number) => new Date(now + offset).toISOString();
  const obs = (id: string, offset: number, caregiver: string, note: string, coord?: Record<string, any>) =>
    records.push({
      id, collection: 'observations', babyId: b1, type: 'observation', at: iso(offset), caregiver, note,
      extraPayload: coord ? { coord: { v: 1, ...coord } } : undefined,
    });
  for (const [id, offset, caregiver] of [['demo-dup-a', -100 * 60000, h('demo_grandma')], ['demo-dup-b', -98 * 60000, h('demo_mom')]] as const) {
    records.push({ id, collection: 'care_records', babyId: b1, type: 'feed', at: iso(offset), method: 'formula', ml: 110, caregiver, note: '' });
  }
  records.push({ id: 'demo-diaper-1', collection: 'care_records', babyId: b1, type: 'diaper', at: iso(-70 * 60000), diaper: 'both', caregiver: h('demo_grandma'), note: '' });
  obs('demo-note-1', -5 * H, h('demo_grandma'), h('demo_note_walk'));
  obs('demo-ho-1', -26 * H, h('demo_dad'), h('demo_ho_bag'), { kind: 'handover' });
  obs('demo-ho-1-ack', -25.5 * H, h('demo_mom'), h('demo_ho_ack'), { kind: 'handover_ack', ref: 'demo-ho-1' });
  obs('demo-ho-2', -1 * H, h('demo_grandma'), h('demo_ho_jacket'), { kind: 'handover' });
  obs('demo-task-1', -20 * H, h('demo_mom'), h('demo_task_diapers'), { kind: 'task', category: 'care', due: iso(20 * H) });
  obs('demo-task-2', -30 * H, h('demo_dad'), h('demo_task_booklet'), { kind: 'task', category: 'appointment', due: null });
  obs('demo-task-3', -30 * H, h('demo_dad'), h('demo_task_laundry'), { kind: 'task', category: 'care', due: null });
  obs('demo-task-3-done', -8 * H, h('demo_grandma'), h('demo_task_done'), { kind: 'task_state', ref: 'demo-task-3', done: true });
  records.push({ id: 'demo-appt-1', collection: 'appointments', babyId: b1, type: 'appointment', at: iso(3 * D), title: h('demo_routine_visit'), caregiver: h('demo_mom'), note: '' });

  return { babies, records };
}
