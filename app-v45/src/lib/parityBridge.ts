import Report from '@www/report.js';
import DocImport from '@www/docimport.js';
import Knowledge from '@www/knowledge.js';
import FCVault from '@www/vault42.js';
import Intelligence from '@www/intelligence.js';
import Extended from '@www/extended.js';
import LegacyMigration from '@v44/migration/legacyMigration.js';
import UniversalMigration from '@v44/migration/universalReconciliation.js';
import Platform from '@v44/platform/adapters.js';
import type { BabyProfile, CareRecordItem } from '../types';
import { localDateKey } from './nurtureHelpers';

/**
 * Converts V4.7 React state into the canonical V4.3 legacy state structure
 * so existing Report, CSV, and FCVault backup engines work losslessly.
 */
export function toLegacyState(
  babies: BabyProfile[],
  records: CareRecordItem[],
  activeBabyId: string,
  theme: 'light' | 'dark',
  sleepTimers: Record<string, string>
) {
  const entries: any[] = [];
  const measures: any[] = [];
  const appointments: any[] = [];
  const observations: any[] = [];

  for (const r of records) {
    const extra = r.extraPayload && typeof r.extraPayload === 'object' ? r.extraPayload : {};
    if (r.collection === 'growth_measurements' || r.type === 'growth') {
      measures.push({
        ...extra,
        id: r.id,
        baby: r.babyId,
        at: r.at,
        weight: r.weight_g ?? undefined,
        length: r.length_cm ?? undefined,
        head: r.head_cm ?? undefined,
        note: r.note || '',
      });
    } else if (r.collection === 'appointments' || r.type === 'appointment') {
      appointments.push({
        ...extra,
        id: r.id,
        baby: r.babyId,
        at: r.at,
        title: r.title || 'Consulta',
        note: r.note || '',
        early: 15,
      });
    } else if (r.collection === 'observations' || r.type === 'observation') {
      observations.push({
        ...extra,
        id: r.id,
        baby: r.babyId,
        at: r.at,
        note: r.note || '',
      });
    } else {
      entries.push({
        ...extra,
        id: r.id,
        baby: r.babyId,
        type: r.type,
        at: r.at,
        method: r.method,
        ml: r.ml ?? undefined,
        minutes: r.minutes ?? undefined,
        pee: r.diaper === 'wet' || r.diaper === 'both' ? 'yes' : r.diaper === 'unknown' ? 'unknown' : 'no',
        poo: r.diaper === 'dirty' || r.diaper === 'both' ? 'yes' : r.diaper === 'unknown' ? 'unknown' : 'no',
        temperature: r.temperature ?? undefined,
        title: r.title,
        note: r.note || '',
        source: r.caregiver || '',
      });
    }
  }

  return {
    version: 1,
    active: activeBabyId || babies[0]?.id || '',
    theme,
    babies: babies.map((b) => ({
      id: b.id,
      name: b.name,
      birth: b.birth,
      sex: b.sex || 'X',
      gestation: b.gestation || '',
      feeding: b.feeding || 'mixed',
      milk: b.milk || '',
      interval: 180,
      limit: null,
      clinical: b.clinical || '',
      alarm: false,
      early: 10,
    })),
    entries,
    measures,
    appointments,
    observations,
    sleepTimers: Object.fromEntries(Object.entries(sleepTimers).map(([k, v]) => [k, { startedAt: v }])),
  };
}

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[data-lazy-src="${src}"]`)) {
      resolve();
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.dataset.lazySrc = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Não foi possível carregar ${src}`));
    document.head.appendChild(s);
  });
}

export async function exportCsvRecords(
  babies: BabyProfile[],
  records: CareRecordItem[],
  activeBabyId: string,
  daysBack: number | null
) {
  (globalThis as any).BCI = Intelligence;
  (globalThis as any).BCI31 = Extended;
  const legacy = toLegacyState(babies, records, activeBabyId, 'light', {});
  const to = localDateKey(new Date());
  const from = daysBack ? localDateKey(new Date(Date.now() - (daysBack - 1) * 86400000)) : '2000-01-01';
  const data = Report.collect(legacy, activeBabyId, from, to, new Date());
  const sets = Report.csvSets(data);
  const firstKey = Object.keys(sets)[0] || 'registos';
  const csv = Report.toCSV(sets[firstKey].rows);
  return Platform.exportFile({
    filename: `nurture-${Report.slug(data.baby.name)}-${firstKey}-${to}.csv`,
    content: csv,
    mimeType: 'text/csv;charset=utf-8',
  });
}

export async function exportPremiumPdf(
  babies: BabyProfile[],
  records: CareRecordItem[],
  activeBabyId: string,
  daysBack: number | null
) {
  // Lazy-load heavy PDF library & embedded Inter font only on explicit user action
  if (!(window as any).jspdf?.jsPDF) {
    await loadScriptOnce('./vendor/jspdf/jspdf.umd.min.js');
  }
  if (!(window as any).NURTURE_FONTS) {
    try { await loadScriptOnce('./vendor/fonts/inter-pdf.js'); } catch {}
  }
  if (!(window as any).jspdf?.jsPDF) throw new Error('Motor PDF indisponível neste ambiente.');

  (globalThis as any).BCI = Intelligence;
  (globalThis as any).BCI31 = Extended;
  const legacy = toLegacyState(babies, records, activeBabyId, 'light', {});
  const to = localDateKey(new Date());
  const from = daysBack ? localDateKey(new Date(Date.now() - (daysBack - 1) * 86400000)) : '2000-01-01';
  const data = Report.collect(legacy, activeBabyId, from, to, new Date());
  const doc = Report.buildPDF(data, { includeHistory: true });
  const dataUri = doc.output('datauristring');
  const b64 = dataUri.split(',')[1] || '';
  return Platform.exportFile({
    filename: `nurture-relatorio-${Report.slug(data.baby.name)}-${to}.pdf`,
    content: b64,
    mimeType: 'application/pdf',
    isBase64: true,
  });
}

/**
 * Local PDF / DOCX / image (OCR) / text extraction using lazy-loaded vendor libraries.
 * Runs 100% locally in the browser; never uploads files to external servers or AI.
 */
export async function extractTextFromLocalFile(file: File): Promise<{ text: string; engine: string }> {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.txt') || name.endsWith('.csv') || name.endsWith('.md')) {
    return { text: await file.text(), engine: 'text' };
  }
  if (name.endsWith('.docx')) {
    if (!(window as any).mammoth) await loadScriptOnce('./vendor/mammoth.browser.min.js');
    const res = await (window as any).mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { text: res?.value || '', engine: 'mammoth-docx' };
  }
  if (name.endsWith('.pdf')) {
    if (!(window as any).pdfjsLib) await loadScriptOnce('./vendor/pdf.min.js');
    const pdfjs = (window as any).pdfjsLib;
    pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js';
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= Math.min(pdf.numPages, 12); i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      pages.push(tc.items.map((it: any) => it.str || '').join(' '));
    }
    return { text: pages.join('\n'), engine: 'pdfjs' };
  }
  if (/\.(png|jpe?g|webp|bmp)$/.test(name)) {
    if (!(window as any).Tesseract) await loadScriptOnce('./vendor/tesseract/tesseract.min.js');
    const worker = await (window as any).Tesseract.createWorker('por', 1, {
      workerPath: './vendor/tesseract/worker.min.js',
      corePath: './vendor/tesseract/core',
      langPath: './vendor/tesseract/lang',
    });
    try {
      const out = await worker.recognize(file);
      return { text: out?.data?.text || '', engine: 'tesseract-ocr' };
    } finally {
      await worker.terminate();
    }
  }
  throw new Error('Formato não suportado. Usa .txt, .pdf, .docx ou imagem (.png/.jpg).');
}

export async function exportPlainBackup(
  babies: BabyProfile[],
  records: CareRecordItem[],
  activeBabyId: string,
  theme: 'light' | 'dark',
  sleepTimers: Record<string, string>
) {
  const legacy = toLegacyState(babies, records, activeBabyId, theme, sleepTimers);
  return Platform.exportFile({
    filename: `nurture-backup-${localDateKey(new Date())}.json`,
    content: JSON.stringify(legacy, null, 2),
    mimeType: 'application/json',
  });
}

export async function exportEncryptedBackup(
  babies: BabyProfile[],
  records: CareRecordItem[],
  activeBabyId: string,
  theme: 'light' | 'dark',
  sleepTimers: Record<string, string>,
  password: string
) {
  if (!FCVault.available()) throw new Error('WebCrypto indisponível neste contexto (usa HTTPS ou localhost).');
  const legacy = toLegacyState(babies, records, activeBabyId, theme, sleepTimers);
  const sealed = await FCVault.seal(legacy, password);
  return Platform.exportFile({
    filename: `nurture-${localDateKey(new Date())}.fcbackup`,
    content: JSON.stringify(sealed),
    mimeType: 'application/json',
  });
}

export async function previewLegacyBackupImport(
  rawText: string,
  password: string,
  resolutions: Record<string, any>,
  activeBaby?: BabyProfile | null,
  existingRecords?: CareRecordItem[],
  explicitBabyMapping?: Record<string, string>
) {
  const trimmed = String(rawText || '').trim();
  let sourceForPreview: any;
  let universalMeta: any = null;
  if (trimmed.startsWith('{')) {
    sourceForPreview = JSON.parse(trimmed);
  } else {
    // Require explicit source-to-target baby mapping (never match by name alone, never fabricate birth dates)
    const mapping: Record<string, string> = { ...(explicitBabyMapping || {}) };
    const parsed = await UniversalMigration.parseUniversalSource(trimmed, {
      targetBabyId: null,
      babyMapping: mapping,
    });
    const existingLegacy = activeBaby
      ? toLegacyState([activeBaby], existingRecords || [], activeBaby.id, 'light', {})
      : { babies: [], entries: [], measures: [], appointments: [], observations: [], sleepTimers: {} };
    const reconciliation = UniversalMigration.reconcileStates(existingLegacy, parsed, {
      babyMapping: mapping,
      allowCreateBabies: false,
    });
    const unresolvedBabies = (parsed.sourceBabies || []).filter((sb: any) => sb.name && !mapping[sb.name]);
    const hasBlockingIssues =
      unresolvedBabies.length > 0 ||
      (parsed.invalidRows && parsed.invalidRows.length > 0) ||
      (reconciliation.report.conflicts && reconciliation.report.conflicts.length > 0) ||
      !activeBaby?.id;

    universalMeta = {
      sourceFormat: parsed.sourceFormat,
      warnings: parsed.warnings || [],
      invalidRows: parsed.invalidRows || [],
      unresolvedBabies,
      reconciliation: reconciliation.report,
      hasBlockingIssues,
    };
    // Exclude confirmed duplicates from the actual import plan
    sourceForPreview = {
      version: 1,
      active: activeBaby?.id || null,
      babies: activeBaby
        ? [{
            id: activeBaby.id,
            name: activeBaby.name,
            birth: (activeBaby as any).birthDate || (activeBaby as any).birth || '',
            sex: activeBaby.sex || 'X',
            feeding: (activeBaby as any).feedingMode || (activeBaby as any).feeding || 'mixed',
            interval: (activeBaby as any).feedIntervalMin || (activeBaby as any).interval || 180,
          }]
        : [],
      entries: reconciliation.addedItems.entries,
      measures: reconciliation.addedItems.measures,
      appointments: reconciliation.addedItems.appointments,
      observations: reconciliation.addedItems.observations,
      sleepTimers: {},
    };
  }
  const preview = await LegacyMigration.previewLegacyMigration(sourceForPreview, {
    password: password || undefined,
    vault: FCVault,
    defaultTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Lisbon',
    resolutions: resolutions || {},
  });
  if (universalMeta) {
    return {
      ...preview,
      requiresResolution: Boolean(preview.requiresResolution || universalMeta.hasBlockingIssues),
      universalMeta,
    };
  }
  return preview;
}

export function parseLocalDocument(text: string, baby: BabyProfile | null) {
  const parsed = DocImport.parseBabyText(text || '', { referenceDate: new Date() });
  const proposals = DocImport.buildProposals(parsed, baby || { name: '', birth: '', sex: 'X', gestation: '' }, { entries: [], measures: [], appointments: [] });
  return { parsed, proposals };
}

export async function exportCalendarIcs(appointments: CareRecordItem[], babyName: string) {
  const esc = (s: string) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const icsDate = (x: string) => new Date(x).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Nurture//Universal V4.7//PT',
    'CALSCALE:GREGORIAN',
    ...appointments.flatMap((a) => [
      'BEGIN:VEVENT',
      `UID:${a.id}@nurture.local`,
      `DTSTAMP:${icsDate(new Date().toISOString())}`,
      `DTSTART:${icsDate(a.at)}`,
      `DTEND:${icsDate(new Date(new Date(a.at).getTime() + 30 * 60000).toISOString())}`,
      `SUMMARY:${esc(a.title || 'Consulta')}`,
      `DESCRIPTION:${esc(a.note || '')}`,
      'END:VEVENT',
    ]),
    'END:VCALENDAR',
    '',
  ].join('\r\n');

  return Platform.exportFile({
    filename: `nurture-calendario-${Report.slug(babyName || 'bebe')}.ics`,
    content: lines,
    mimeType: 'text/calendar;charset=utf-8',
  });
}

export function searchKnowledge(query: string) {
  const q = String(query || '').trim();
  if (!q) return (Knowledge.topics || []).slice(0, 6);
  return typeof Knowledge.search === 'function' ? Knowledge.search(q).slice(0, 8) : [];
}
