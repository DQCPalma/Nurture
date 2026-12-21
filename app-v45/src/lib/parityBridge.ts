import Report from '@www/report.js';
import DocImport from '@www/docimport.js';
import Knowledge from '@www/knowledge.js';
import FCVault from '@www/vault42.js';
import Intelligence from '@www/intelligence.js';
import Extended from '@www/extended.js';
import LegacyMigration from '@v44/migration/legacyMigration.js';
import UniversalMigration from '@v44/migration/universalReconciliation.js';
import ImportAuth from '@v44/migration/importAuthorization.js';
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
    const caregiverVal = r.caregiver || extra.caregiver || extra.source || undefined;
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
        caregiver: caregiverVal,
        source: caregiverVal || '',
      });
    } else if (r.collection === 'appointments' || r.type === 'appointment') {
      appointments.push({
        ...extra,
        id: r.id,
        baby: r.babyId,
        at: r.at,
        title: r.title || 'Consulta',
        note: r.note || '',
        caregiver: caregiverVal,
        source: caregiverVal || '',
        early: 15,
      });
    } else if (r.collection === 'observations' || r.type === 'observation') {
      observations.push({
        ...extra,
        id: r.id,
        baby: r.babyId,
        at: r.at,
        note: r.note || '',
        caregiver: caregiverVal,
        source: caregiverVal || '',
      });
    } else {
      const hasDiaper = r.diaper === 'wet' || r.diaper === 'dirty' || r.diaper === 'both' || r.diaper === 'unknown';
      const peeVal = extra.pee !== undefined ? extra.pee : (!hasDiaper ? undefined : (r.diaper === 'wet' || r.diaper === 'both' ? 'yes' : r.diaper === 'unknown' ? 'unknown' : 'no'));
      const pooVal = extra.poo !== undefined ? extra.poo : (!hasDiaper ? undefined : (r.diaper === 'dirty' || r.diaper === 'both' ? 'yes' : r.diaper === 'unknown' ? 'unknown' : 'no'));
      entries.push({
        ...extra,
        id: r.id,
        baby: r.babyId,
        type: r.type,
        at: r.at,
        method: r.method,
        ml: r.ml ?? undefined,
        minutes: r.minutes ?? undefined,
        pee: peeVal,
        poo: pooVal,
        temperature: r.temperature ?? undefined,
        title: r.title,
        note: r.note || '',
        caregiver: caregiverVal,
        source: caregiverVal || '',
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

export interface ImportSourceFile {
  name: string;
  bytes: Uint8Array;
  sha256: string;
}

export interface PerFilePreviewSummary {
  name: string;
  sha256: string;
  format: string;
  entries: number;
  measures: number;
  appointments: number;
  observations: number;
  rejectedRows: number;
  conflicts: number;
  warnings: string[];
  isReferenceOnly: boolean;
}

export interface ImportAuthorizationBinding {
  sourceHash: string;
  accountId: string;
  familyId: string;
  babyId: string | null;
  babyMappingHash: string;
}

export const sha256Hex = (bytes: Uint8Array): Promise<string> => ImportAuth.sha256Hex(bytes);
export const computeBatchHash = (sources: ImportSourceFile[]): Promise<string> => ImportAuth.computeBatchHash(sources);
export const hashBabyMapping = (mapping: Record<string, string>): Promise<string> => ImportAuth.hashBabyMapping(mapping);
export const verifyImportAuthorization = (
  binding: ImportAuthorizationBinding | null | undefined,
  live: Partial<ImportAuthorizationBinding> & { sources?: ImportSourceFile[]; babyMapping?: Record<string, string> }
): Promise<{ ok: boolean; reason?: string }> => ImportAuth.verifyImportAuthorization(binding, live);

export async function readImportSourceFiles(files: File[]): Promise<{ sources: ImportSourceFile[]; batchHash: string }> {
  const sources: ImportSourceFile[] = await Promise.all(
    files.map(async (f) => {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const sha256 = await sha256Hex(bytes);
      return { name: f.name || 'unnamed', bytes, sha256 };
    })
  );
  const canonical = sources
    .map((s) => `${s.name}:${s.sha256}`)
    .sort()
    .join('\n');
  const batchHash = await sha256Hex(new TextEncoder().encode(canonical));
  return { sources, batchHash };
}

function decodeSourceText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function tagProvenance<T extends Record<string, any>>(items: T[], fileName: string, sha256: string): T[] {
  return (items || []).map((item) => ({
    ...item,
    _provenance: {
      ...(item._provenance && typeof item._provenance === 'object' ? item._provenance : {}),
      fileName,
      fileSha256: sha256,
    },
  }));
}

export async function previewLegacyBackupImport(
  rawInput: string | ImportSourceFile[],
  password: string,
  resolutions: Record<string, any>,
  activeBaby?: BabyProfile | null,
  existingRecords?: CareRecordItem[],
  explicitBabyMapping?: Record<string, string>,
  destinationContext?: { accountId?: string | null; familyId?: string | null }
) {
  const sources: ImportSourceFile[] = typeof rawInput === 'string'
    ? [{ name: 'inline-source', bytes: new TextEncoder().encode(rawInput), sha256: await sha256Hex(new TextEncoder().encode(rawInput)) }]
    : rawInput;

  if (!sources.length) {
    throw new Error('No source files selected.');
  }

  // Single JSON/encrypted legacy backup fast-path (preserves full LegacyMigration vault/resolution flow)
  if (sources.length === 1) {
    const singleText = decodeSourceText(sources[0].bytes).trim();
    if (singleText.startsWith('{')) {
      const parsedJson = JSON.parse(singleText);
      const preview = await LegacyMigration.previewLegacyMigration(parsedJson, {
        password: password || undefined,
        vault: FCVault,
        defaultTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Lisbon',
        resolutions: resolutions || {},
      });
      const perFileSummaries: PerFilePreviewSummary[] = [{
        name: sources[0].name,
        sha256: sources[0].sha256,
        format: parsedJson.format === 'francisco-encrypted' || (parsedJson.v && parsedJson.ct) ? 'fcbackup_encrypted' : 'legacy_json',
        entries: preview.counts.entries || 0,
        measures: preview.counts.measures || 0,
        appointments: preview.counts.appointments || 0,
        observations: preview.counts.observations || 0,
        rejectedRows: 0,
        conflicts: 0,
        warnings: [],
        isReferenceOnly: false,
      }];
      return {
        ...preview,
        universalMeta: {
          sourceFormat: perFileSummaries[0].format,
          perFileSummaries,
          warnings: [],
          invalidRows: [],
          unresolvedBabies: [],
          reconciliation: {
            skippedDuplicates: { entries: 0, measures: 0, appointments: 0, observations: 0 },
            conflicts: [],
          },
          hasBlockingIssues: false,
          destinationContext: destinationContext || null,
        },
      };
    }
  }

  // Multi-file & universal CSV/backup ingestion: parse EVERY source independently, keep provenance, reconcile across all files
  const mapping: Record<string, string> = { ...(explicitBabyMapping || {}) };
  let workingTarget: any = activeBaby
    ? toLegacyState([activeBaby], existingRecords || [], activeBaby.id, 'light', {})
    : { babies: [], entries: [], measures: [], appointments: [], observations: [], sleepTimers: {} };

  const perFileSummaries: PerFilePreviewSummary[] = [];
  const allWarnings: string[] = [];
  const allInvalidRows: any[] = [];
  const allConflicts: any[] = [];
  const unresolvedBabyMap = new Map<string, any>();
  const combinedAdded = { entries: [] as any[], measures: [] as any[], appointments: [] as any[], observations: [] as any[] };
  const totalSkipped = { entries: 0, measures: 0, appointments: 0, observations: 0 };

  for (const src of sources) {
    const text = decodeSourceText(src.bytes).trim();
    let parsed: any;
    try {
      parsed = await UniversalMigration.parseUniversalSource(text, {
        targetBabyId: null,
        babyMapping: mapping,
        password: password || undefined,
        vault: FCVault,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/daily summary/i.test(msg)) {
        allWarnings.push(`${src.name}: daily summary CSV used as reconciliation reference only (0 care events imported).`);
        perFileSummaries.push({
          name: src.name,
          sha256: src.sha256,
          format: 'daily_summary_csv',
          entries: 0,
          measures: 0,
          appointments: 0,
          observations: 0,
          rejectedRows: 0,
          conflicts: 0,
          warnings: [msg],
          isReferenceOnly: true,
        });
        continue;
      }
      // Never silently drop a corrupt or wrong-password file: record it in perFileSummaries and block import
      allWarnings.push(`${src.name}: ${msg}`);
      allInvalidRows.push({ fileName: src.name, error: msg });
      perFileSummaries.push({
        name: src.name,
        sha256: src.sha256,
        format: 'error',
        entries: 0,
        measures: 0,
        appointments: 0,
        observations: 0,
        rejectedRows: 1,
        conflicts: 0,
        warnings: [msg],
        isReferenceOnly: false,
      });
      continue;
    }

    const isReferenceOnly = parsed.sourceFormat === 'daily_summary_csv';
    const fileWarnings: string[] = [...(parsed.warnings || [])];
    const fileInvalidRows: any[] = (parsed.invalidRows || []).map((row: any) => ({ ...row, fileName: src.name }));
    allInvalidRows.push(...fileInvalidRows);
    for (const sb of parsed.sourceBabies || []) {
      if (sb.name && !mapping[sb.name]) {
        unresolvedBabyMap.set(sb.name, sb);
      }
    }

    if (isReferenceOnly) {
      allWarnings.push(`${src.name}: daily summary CSV used as reconciliation reference only (0 care events imported).`);
      perFileSummaries.push({
        name: src.name,
        sha256: src.sha256,
        format: parsed.sourceFormat,
        entries: 0,
        measures: 0,
        appointments: 0,
        observations: 0,
        rejectedRows: fileInvalidRows.length,
        conflicts: 0,
        warnings: fileWarnings,
        isReferenceOnly: true,
      });
      continue;
    }

    const reconciliation = UniversalMigration.reconcileStates(workingTarget, parsed, {
      babyMapping: mapping,
      allowCreateBabies: false,
    });

    const addedEntries = tagProvenance(reconciliation.addedItems.entries, src.name, src.sha256);
    const addedMeasures = tagProvenance(reconciliation.addedItems.measures, src.name, src.sha256);
    const addedAppointments = tagProvenance(reconciliation.addedItems.appointments, src.name, src.sha256);
    const addedObservations = tagProvenance(reconciliation.addedItems.observations, src.name, src.sha256);

    combinedAdded.entries.push(...addedEntries);
    combinedAdded.measures.push(...addedMeasures);
    combinedAdded.appointments.push(...addedAppointments);
    combinedAdded.observations.push(...addedObservations);

    // Advance workingTarget so subsequent files in the same batch deduplicate against earlier files too
    workingTarget = {
      ...workingTarget,
      entries: [...workingTarget.entries, ...addedEntries],
      measures: [...workingTarget.measures, ...addedMeasures],
      appointments: [...workingTarget.appointments, ...addedAppointments],
      observations: [...workingTarget.observations, ...addedObservations],
    };

    const skipped = reconciliation.report.skippedDuplicates || {};
    totalSkipped.entries += skipped.entries || 0;
    totalSkipped.measures += skipped.measures || 0;
    totalSkipped.appointments += skipped.appointments || 0;
    totalSkipped.observations += skipped.observations || 0;

    const fileConflicts = (reconciliation.report.conflicts || []).map((c: any) => ({ ...c, fileName: src.name }));
    allConflicts.push(...fileConflicts);
    for (const w of fileWarnings) allWarnings.push(`${src.name}: ${w}`);

    perFileSummaries.push({
      name: src.name,
      sha256: src.sha256,
      format: parsed.sourceFormat,
      entries: addedEntries.length,
      measures: addedMeasures.length,
      appointments: addedAppointments.length,
      observations: addedObservations.length,
      rejectedRows: fileInvalidRows.length,
      conflicts: fileConflicts.length,
      warnings: fileWarnings,
      isReferenceOnly: false,
    });
  }

  const unresolvedBabies = Array.from(unresolvedBabyMap.values());
  const hasBlockingIssues =
    unresolvedBabies.length > 0 ||
    allInvalidRows.length > 0 ||
    allConflicts.length > 0 ||
    !activeBaby?.id;

  const universalMeta = {
    sourceFormat: perFileSummaries.map((s) => s.format).join(' + '),
    perFileSummaries,
    warnings: allWarnings,
    invalidRows: allInvalidRows,
    unresolvedBabies,
    reconciliation: {
      skippedDuplicates: totalSkipped,
      conflicts: allConflicts,
    },
    hasBlockingIssues,
    destinationContext: destinationContext || null,
  };

  const sourceForPreview = {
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
    entries: combinedAdded.entries,
    measures: combinedAdded.measures,
    appointments: combinedAdded.appointments,
    observations: combinedAdded.observations,
    sleepTimers: {},
  };

  const preview = await LegacyMigration.previewLegacyMigration(sourceForPreview, {
    password: password || undefined,
    vault: FCVault,
    defaultTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Lisbon',
    resolutions: resolutions || {},
  });

  return {
    ...preview,
    requiresResolution: Boolean(preview.requiresResolution || universalMeta.hasBlockingIssues),
    universalMeta,
  };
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
