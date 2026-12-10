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

export function formatBabyAge(birthIso: string): string {
  if (!birthIso) return 'Idade não registada';
  const birth = new Date(birthIso);
  if (Number.isNaN(birth.getTime())) return 'Idade não registada';
  const diffDays = Math.max(0, Math.floor((Date.now() - birth.getTime()) / 86400000));
  if (diffDays < 30) return diffDays === 1 ? '1 dia' : `${diffDays} dias`;
  const months = Math.floor(diffDays / 30.4375);
  const remDays = Math.floor(diffDays - months * 30.4375);
  const mLabel = months === 1 ? '1 mês' : `${months} meses`;
  if (months < 12 && remDays > 0) return `${mLabel} e ${remDays} d`;
  return mLabel;
}

export function formatElapsed(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  if (mins < 1) return 'agora mesmo';
  if (mins < 60) return `há ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `há ${h}h ${String(m).padStart(2, '0')}m` : `há ${h}h`;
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
  return d.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
}

export function formatShortDate(dayKey: string): string {
  const d = new Date(`${dayKey}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dayKey;
  return d.toLocaleDateString('pt-PT', { day: 'numeric', month: 'short' });
}

export function methodLabel(method?: FeedMethod | string): string {
  switch (method) {
    case 'formula': return 'Fórmula';
    case 'expressed': return 'Leite materno (biberão)';
    case 'breast': return 'Peito';
    case 'mixed': return 'Misto';
    default: return 'Toma';
  }
}

export function diaperLabel(d?: DiaperState | null): string {
  switch (d) {
    case 'wet': return 'Xixi';
    case 'dirty': return 'Cocó';
    case 'both': return 'Xixi e cocó';
    case 'unknown': return 'Não registado';
    default: return '';
  }
}

export function describeRecord(r: CareRecordItem): { title: string; detail: string } {
  if (r.type === 'feed') {
    const qty = typeof r.ml === 'number' && r.ml > 0 ? `${r.ml} ml` : 'Sem volume';
    const dTag = r.diaper && r.diaper !== 'unknown' ? ` · ${diaperLabel(r.diaper)}` : '';
    return { title: `${methodLabel(r.method)} · ${qty}`, detail: `${r.note || ''}${dTag}`.replace(/^ · /, '') };
  }
  if (r.type === 'diaper') {
    return { title: `Fralda · ${diaperLabel(r.diaper || 'unknown')}`, detail: r.note || '' };
  }
  if (r.type === 'sleep') {
    return { title: `Sono · ${r.minutes ? formatDuration(r.minutes) : 'Duração não registada'}`, detail: r.note || '' };
  }
  if (r.type === 'growth') {
    const parts: string[] = [];
    if (r.weight_g) parts.push(`${(r.weight_g / 1000).toFixed(2)} kg`);
    if (r.length_cm) parts.push(`${r.length_cm} cm`);
    if (r.head_cm) parts.push(`PC ${r.head_cm} cm`);
    return { title: `Crescimento · ${parts.join(' · ') || 'Medição'}`, detail: r.note || '' };
  }
  if (r.type === 'health') {
    const temp = r.temperature ? `${r.temperature.toFixed(1)} °C` : '';
    return { title: `Saúde · ${r.title || temp || 'Registo'}`, detail: [temp && r.title ? temp : '', r.note || ''].filter(Boolean).join(' · ') };
  }
  if (r.type === 'appointment') {
    return { title: `Consulta · ${r.title || 'Agendamento'}`, detail: r.note || '' };
  }
  if (r.type === 'observation') {
    return { title: 'Observação', detail: r.note || '' };
  }
  return { title: r.type === 'food' ? 'Alimentação sólida' : 'Memória', detail: r.note || '' };
}

export function friendlySyncLabel(status: string, pending: number, conflicts: number, isDemo: boolean): string {
  if (conflicts > 0) return 'Alteração em conflito · rever';
  if (status === 'syncing') return 'A sincronizar…';
  if (status === 'offline') return pending > 0 ? `Sem ligação · ${pending} por enviar` : 'Sem ligação · guardado localmente';
  if (status === 'partial') return `${pending} por enviar`;
  if (status === 'synced-simulated' || isDemo) return 'Demo local (cloud simulada)';
  if (status === 'synced') return 'Família sincronizada';
  return 'Só neste dispositivo';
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
  const H = 3600000;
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
      birth: new Date(now - 140 * D).toISOString().slice(0, 16),
      sex: 'M',
      gestation: '40',
      feeding: 'formula',
      milk: 'Fórmula Exemplo 1',
    },
  ];

  const records: CareRecordItem[] = [];
  let seq = 1;
  for (let d = 6; d >= 0; d--) {
    const feedHours = [2, 6, 9, 13, 17, 21];
    for (const hr of feedHours) {
      const t = new Date(now - d * D);
      t.setHours(hr, (hr * 7) % 50, 0, 0);
      if (t.getTime() > now - 15 * 60000) continue;
      const ml = 105 + ((d + hr) % 4) * 10;
      records.push({
        id: `demo-feed-${seq++}`,
        collection: 'care_records',
        babyId: b1,
        type: 'feed',
        at: t.toISOString(),
        method: hr % 2 === 0 ? 'expressed' : 'formula',
        ml,
        diaper: hr % 6 === 0 ? 'both' : 'wet',
        caregiver: hr % 2 === 0 ? 'Mãe (Demo)' : 'Pai (Demo)',
        note: '',
      });
    }
    const sleepT = new Date(now - d * D);
    sleepT.setHours(14, 10, 0, 0);
    if (sleepT.getTime() < now) {
      records.push({
        id: `demo-sleep-${seq++}`,
        collection: 'care_records',
        babyId: b1,
        type: 'sleep',
        at: sleepT.toISOString(),
        minutes: 95 + (d % 3) * 20,
        caregiver: 'Mãe (Demo)',
      });
    }
  }

  // Growth measurements for Baby 1
  [
    { daysAgo: 45, w: 3450, l: 50.5, h: 35.0 },
    { daysAgo: 21, w: 4280, l: 53.5, h: 36.8 },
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
      caregiver: 'Consulta (Demo)',
      note: 'Valor fictício',
    });
  });

  // A couple of records for Baby 2 to prove multi-baby filtering
  records.push({
    id: `demo-b2-feed-1`,
    collection: 'care_records',
    babyId: b2,
    type: 'feed',
    at: new Date(now - 2 * H).toISOString(),
    method: 'formula',
    ml: 150,
    diaper: 'wet',
    caregiver: 'Pai (Demo)',
  });
  records.push({
    id: `demo-b2-growth-1`,
    collection: 'growth_measurements',
    babyId: b2,
    type: 'growth',
    at: new Date(now - 5 * D).toISOString(),
    weight_g: 6850,
    length_cm: 63.5,
    head_cm: 41.2,
    caregiver: 'Consulta (Demo)',
  });

  return { babies, records };
}
