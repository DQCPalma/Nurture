/* Nurture V5.5.1 — Universal Legacy Migration & Reconciliation Engine.
 * Supports exact V4.3.11 CSV exports (Detailed, Growth, Appointments),
 * AES-256-GCM .fcbackup / .vault.csv, legacy JSON, and PDF-assisted review.
 * Never matches babies by name alone; never imports daily summaries as care events.
 */
(function (root, factory) {
  const mod = factory(typeof require === 'function' ? require('./legacyMigration.js') : root.NurtureLegacyMigration);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.NurtureUniversalMigration = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (legacy) {
  'use strict';

  const PT_TYPE_MAP = {
    'feed': 'feed', 'alimentação': 'feed', 'alimentacao': 'feed', 'leite': 'feed', 'toma': 'feed',
    'diaper': 'diaper', 'fralda': 'diaper',
    'sleep': 'sleep', 'sono': 'sleep', 'sesta': 'sleep',
    'health': 'health', 'saúde': 'health', 'saude': 'health',
    'food': 'food', 'alimentos': 'food', 'alimentação complementar': 'food',
    'memory': 'memory', 'memória': 'memory', 'memoria': 'memory',
  };

  const PT_METHOD_MAP = {
    'formula': 'formula', 'fórmula': 'formula', 'leite adaptado': 'formula',
    'expressed': 'expressed', 'leite materno (biberão)': 'expressed', 'leite materno (biberao)': 'expressed', 'extraído': 'expressed', 'extraido': 'expressed',
    'breast': 'breast', 'amamentação': 'breast', 'amamentacao': 'breast', 'peito': 'breast',
  };

  function normHeader(s) {
    return String(s ?? '').replace(/^\uFEFF/, '').trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function parseCsvRows(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    if (!clean.trim()) return [];
    const firstLine = clean.split(/\r?\n/)[0] || '';
    const sep = (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length ? ';' : ',';
    const rows = [];
    let row = [], cell = '', inQuotes = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i], next = clean[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') { cell += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cell += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === sep) {
        row.push(cell.trim()); cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell.trim()); rows.push(row); row = []; cell = ''; i++;
      } else if (ch === '\n') {
        row.push(cell.trim()); rows.push(row); row = []; cell = '';
      } else {
        cell += ch;
      }
    }
    if (cell.length || row.length) { row.push(cell.trim()); rows.push(row); }
    return rows.filter((r) => r.some((c) => c !== ''));
  }

  function parseOptionalNumber(v) {
    const s = String(v ?? '').trim().replace(/^'/, '');
    if (!s || s === '—' || s === '-' || /^n\/a$/i.test(s) || /^nao registado$/i.test(normHeader(s))) return null;
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function mapDiaperStatus(v) {
    const s = normHeader(v);
    if (!s || s === 'nao registado' || s === 'unknown' || s === '—' || s === '-') return 'unknown';
    if (s === 'sim' || s === 'yes') return 'yes';
    if (s === 'nao' || s === 'no') return 'no';
    if (s === 'pouco' || s === 'little') return 'little';
    if (s === 'duvidoso' || s === 'uncertain') return 'uncertain';
    return 'unknown';
  }

  function normalizeDateTime(dateStr, timeStr) {
    const d = String(dateStr || '').trim();
    const t = String(timeStr || '').trim();
    if (!d) return { at: null, timeKnown: false, timezone: 'Europe/Lisbon', dstAmbiguous: false };
    // Already ISO datetime
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(d)) {
      return { at: d, timeKnown: true, timezone: 'Europe/Lisbon', dstAmbiguous: isLisbonDstAmbiguous(d) };
    }
    // DD/MM/YYYY -> YYYY-MM-DD
    let isoDate = d;
    const dm = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(d);
    if (dm) isoDate = `${dm[3]}-${dm[2]}-${dm[1]}`;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
      return { at: null, timeKnown: false, timezone: 'Europe/Lisbon', dstAmbiguous: false };
    }
    if (!t || t === '—' || t === '-') {
      // Date-only: never invent a measurement time
      return { at: isoDate, timeKnown: false, timezone: 'Europe/Lisbon', dstAmbiguous: false };
    }
    const tm = /^(\d{1,2}):(\d{2})/.exec(t);
    if (!tm) return { at: isoDate, timeKnown: false, timezone: 'Europe/Lisbon', dstAmbiguous: false };
    const hh = tm[1].padStart(2, '0'), mm = tm[2];
    const at = `${isoDate}T${hh}:${mm}`;
    return { at, timeKnown: true, timezone: 'Europe/Lisbon', dstAmbiguous: isLisbonDstAmbiguous(at) };
  }

  function isLisbonDstAmbiguous(isoLocal) {
    // Last Sunday of October between 01:00 and 01:59 in Europe/Lisbon
    const m = /^(\d{4})-10-(\d{2})T01:(\d{2})/.exec(isoLocal);
    if (!m) return false;
    const year = Number(m[1]), day = Number(m[2]);
    const dt = new Date(Date.UTC(year, 9, day));
    return dt.getUTCDay() === 0 && day >= 25;
  }

  function stableId(prefix, parts) {
    const raw = parts.map((p) => String(p ?? '')).join('|');
    let h = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `${prefix}_${(h >>> 0).toString(16).padStart(8, '0')}`;
  }

  function detectCsvKind(headers) {
    const h = headers.map(normHeader);
    if (h.some((x) => x.includes('tomas')) && h.some((x) => x.includes('leite')) && !h.includes('tipo')) {
      return 'daily_summary_unsupported';
    }
    // Exact V4.3.11 Detailed records: Bebé;Data;Hora;Dia;Idade (dias);Tipo;Descrição;Método;Quantidade (ml);Duração (min);Xixi;Cocó;Cor;Consistência;Temperatura (°C);Nota;Origem
    if (h.includes('tipo') && (h.includes('quantidade (ml)') || h.includes('ml') || h.includes('xixi') || h.includes('metodo'))) {
      return 'detailed_records_csv';
    }
    // Exact V4.3.11 Growth: Bebé;Data;Idade (dias);Peso (g);Comprimento (cm);Perímetro cefálico (cm);...
    if (h.some((x) => x.includes('peso')) && (h.some((x) => x.includes('comprimento')) || h.some((x) => x.includes('perimetro')) || h.some((x) => x.includes('pc')))) {
      return 'growth_csv';
    }
    // Exact V4.3.11 Appointments: Bebé;Data;Hora;Tipo;Título;Nota
    if (h.includes('titulo') || h.includes('title')) {
      return 'appointments_csv';
    }
    return 'unknown_csv';
  }

  function resolveMappedBabyId(sourceBabyLabel, babyMapping, defaultTargetId) {
    const key = String(sourceBabyLabel || '').trim();
    if (babyMapping && key && Object.prototype.hasOwnProperty.call(babyMapping, key)) {
      return babyMapping[key];
    }
    if (babyMapping && Object.prototype.hasOwnProperty.call(babyMapping, '*')) {
      return babyMapping['*'];
    }
    return defaultTargetId || null;
  }

  async function parseUniversalSource(rawText, opts = {}) {
    const text = String(rawText || '').trim();
    if (!text) {
      return {
        sourceFormat: 'empty',
        authoritative: false,
        sourceBabies: [],
        warnings: ['Empty source file'],
        invalidRows: [],
        state: { version: 1, active: opts.targetBabyId || null, babies: [], entries: [], measures: [], appointments: [], observations: [], sleepTimers: {} },
      };
    }

    // 1. Encrypted (.fcbackup / .vault.csv) or Legacy JSON
    let jsonText = text.startsWith('{') ? text : null;
    if (!jsonText && (text.startsWith('NURTURE_ENCRYPTED_BACKUP_CSV_V1') || text.startsWith('NURTURE_VAULT_CSV_V1'))) {
      const jsonLine = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith('{'));
      if (jsonLine) jsonText = jsonLine;
    }
    if (jsonText) {
      const parsed = JSON.parse(jsonText);
      if (legacy && legacy.isEncryptedEnvelope(parsed)) {
        const loaded = await legacy.loadLegacyBackup(jsonText, { password: opts.password, vault: opts.vault });
        const st = loaded.state || loaded;
        return {
          sourceFormat: opts.fileName && /\.vault\.csv$/i.test(opts.fileName) ? 'encrypted_vault_csv' : 'encrypted_fcbackup',
          authoritative: true,
          sourceBabies: (st.babies || []).map((b) => ({ id: b.id, name: b.name })),
          warnings: [],
          invalidRows: [],
          state: st,
        };
      }
      if (parsed && parsed.version === 1 && Array.isArray(parsed.babies)) {
        return {
          sourceFormat: 'legacy_json',
          authoritative: true,
          sourceBabies: (parsed.babies || []).map((b) => ({ id: b.id, name: b.name })),
          warnings: [],
          invalidRows: [],
          state: parsed,
        };
      }
      throw new Error('Unrecognized JSON backup format');
    }

    // 2. CSV formats
    const rows = parseCsvRows(text);
    if (rows.length === 0) {
      return {
        sourceFormat: 'empty_csv',
        authoritative: false,
        sourceBabies: [],
        warnings: ['CSV file is empty'],
        invalidRows: [],
        state: { version: 1, active: opts.targetBabyId || null, babies: [], entries: [], measures: [], appointments: [], observations: [], sleepTimers: {} },
      };
    }
    const kind = detectCsvKind(rows[0]);
    if (kind === 'daily_summary_unsupported') {
      throw new Error('Daily summary CSV cannot be imported as individual care events');
    }
    if (kind === 'unknown_csv') {
      throw new Error('Unsupported CSV format');
    }

    const headers = rows[0].map(normHeader);
    const idx = (pred) => headers.findIndex(pred);
    const iBaby = idx((h) => h === 'bebe' || h === 'baby');
    const iDate = idx((h) => h === 'data' || h === 'data/hora' || h === 'at');
    const iTime = idx((h) => h === 'hora' || h === 'time');

    const warnings = [];
    const invalidRows = [];
    const sourceBabiesSet = new Set();
    const state = {
      version: 1,
      active: opts.targetBabyId || null,
      babies: [],
      entries: [],
      measures: [],
      appointments: [],
      observations: [],
      sleepTimers: {},
    };

    if (rows.length === 1) {
      warnings.push('CSV contains headers only (0 data rows)');
      return { sourceFormat: kind, authoritative: false, sourceBabies: [], warnings, invalidRows, state };
    }

    if (kind === 'detailed_records_csv') {
      const iType = idx((h) => h === 'tipo');
      const iDesc = idx((h) => h === 'descricao' || h === 'titulo' || h === 'title');
      const iMethod = idx((h) => h === 'metodo' || h === 'method');
      const iMl = idx((h) => h === 'quantidade (ml)' || h === 'ml');
      const iMin = idx((h) => h === 'duracao (min)' || h === 'minutos');
      const iPee = idx((h) => h === 'xixi' || h === 'pee');
      const iPoo = idx((h) => h === 'coco' || h === 'poo');
      const iColor = idx((h) => h === 'cor' || h === 'color');
      const iCons = idx((h) => h === 'consistencia' || h === 'consistency');
      const iTemp = idx((h) => h.startsWith('temperatura') || h === 'temperature');
      const iNote = idx((h) => h === 'nota' || h === 'note');
      const iOrigin = idx((h) => h === 'origem' || h === 'source');

      rows.slice(1).forEach((r, rowIdx) => {
        const srcBaby = iBaby >= 0 ? (r[iBaby] || '') : '';
        if (srcBaby) sourceBabiesSet.add(srcBaby);
        const targetBabyId = resolveMappedBabyId(srcBaby, opts.babyMapping, opts.targetBabyId);
        const dtInfo = normalizeDateTime(r[iDate], iTime >= 0 ? r[iTime] : '');
        const rawType = normHeader(r[iType]);
        const mappedType = PT_TYPE_MAP[rawType];
        if (!dtInfo.at || !mappedType) {
          invalidRows.push({ row: rowIdx + 2, reason: 'Invalid date or record type', raw: r });
          return;
        }
        if (dtInfo.dstAmbiguous) warnings.push(`Row ${rowIdx + 2}: Europe/Lisbon DST ambiguous time (${dtInfo.at})`);
        const rawMethod = iMethod >= 0 ? normHeader(r[iMethod]) : '';
        const method = rawMethod ? (PT_METHOD_MAP[rawMethod] || rawMethod) : undefined;
        const ml = iMl >= 0 ? parseOptionalNumber(r[iMl]) : null;
        const minutes = iMin >= 0 ? parseOptionalNumber(r[iMin]) : null;
        const temperature = iTemp >= 0 ? parseOptionalNumber(r[iTemp]) : null;
        const entry = {
          id: stableId('csv_rec', [targetBabyId || srcBaby, dtInfo.at, mappedType, method, ml, minutes, r[iNote]]),
          baby: targetBabyId,
          sourceBaby: srcBaby || null,
          at: dtInfo.at,
          timeKnown: dtInfo.timeKnown,
          timezone: dtInfo.timezone,
          dstAmbiguous: dtInfo.dstAmbiguous,
          type: mappedType,
          title: iDesc >= 0 ? (r[iDesc] || '') : '',
          method,
          ml: mappedType === 'feed' ? ml : null,
          minutes: mappedType === 'sleep' ? minutes : null,
          pee: iPee >= 0 ? mapDiaperStatus(r[iPee]) : 'unknown',
          poo: iPoo >= 0 ? mapDiaperStatus(r[iPoo]) : 'unknown',
          color: iColor >= 0 ? (r[iColor] || '') : '',
          consistency: iCons >= 0 ? (r[iCons] || '') : '',
          temperature,
          note: iNote >= 0 ? (r[iNote] || '') : '',
          source: iOrigin >= 0 ? (r[iOrigin] || 'legacy_csv') : 'legacy_csv',
          provenance: 'detailed_records_csv',
        };
        state.entries.push(entry);
      });
    } else if (kind === 'growth_csv') {
      const iW = idx((h) => h.startsWith('peso') && !h.includes('percentil'));
      const iL = idx((h) => h.startsWith('compr') && !h.includes('percentil'));
      const iH = idx((h) => (h.startsWith('perimetro') || h.startsWith('pc')) && !h.includes('percentil'));
      const iN = idx((h) => h === 'nota' || h === 'note');

      rows.slice(1).forEach((r, rowIdx) => {
        const srcBaby = iBaby >= 0 ? (r[iBaby] || '') : '';
        if (srcBaby) sourceBabiesSet.add(srcBaby);
        const targetBabyId = resolveMappedBabyId(srcBaby, opts.babyMapping, opts.targetBabyId);
        const dtInfo = normalizeDateTime(r[iDate], iTime >= 0 ? r[iTime] : '');
        const weight = iW >= 0 ? parseOptionalNumber(r[iW]) : null;
        const length = iL >= 0 ? parseOptionalNumber(r[iL]) : null;
        const head = iH >= 0 ? parseOptionalNumber(r[iH]) : null;
        if (!dtInfo.at || (weight === null && length === null && head === null)) {
          invalidRows.push({ row: rowIdx + 2, reason: 'Invalid date or all measurements missing', raw: r });
          return;
        }
        state.measures.push({
          id: stableId('csv_gro', [targetBabyId || srcBaby, dtInfo.at, weight, length, head]),
          baby: targetBabyId,
          sourceBaby: srcBaby || null,
          at: dtInfo.at,
          timeKnown: dtInfo.timeKnown,
          timezone: dtInfo.timezone,
          weight,
          length,
          head,
          note: iN >= 0 ? (r[iN] || '') : '',
          provenance: 'growth_csv',
        });
      });
    } else if (kind === 'appointments_csv') {
      const iType = idx((h) => h === 'tipo');
      const iTitle = idx((h) => h === 'titulo' || h === 'title');
      const iN = idx((h) => h === 'nota' || h === 'note');

      rows.slice(1).forEach((r, rowIdx) => {
        const srcBaby = iBaby >= 0 ? (r[iBaby] || '') : '';
        if (srcBaby) sourceBabiesSet.add(srcBaby);
        const targetBabyId = resolveMappedBabyId(srcBaby, opts.babyMapping, opts.targetBabyId);
        const dtInfo = normalizeDateTime(r[iDate], iTime >= 0 ? r[iTime] : '');
        const title = iTitle >= 0 ? (r[iTitle] || '') : '';
        if (!dtInfo.at || !title) {
          invalidRows.push({ row: rowIdx + 2, reason: 'Invalid date or missing appointment title', raw: r });
          return;
        }
        state.appointments.push({
          id: stableId('csv_apt', [targetBabyId || srcBaby, dtInfo.at, title]),
          baby: targetBabyId,
          sourceBaby: srcBaby || null,
          at: dtInfo.at,
          timeKnown: dtInfo.timeKnown,
          timezone: dtInfo.timezone,
          kind: iType >= 0 ? (r[iType] || '') : '',
          title,
          note: iN >= 0 ? (r[iN] || '') : '',
          provenance: 'appointments_csv',
        });
      });
    }

    return {
      sourceFormat: kind,
      authoritative: false,
      sourceBabies: [...sourceBabiesSet].map((name) => ({ id: null, name })),
      warnings,
      invalidRows,
      state,
    };
  }

  function buildPdfAssistedReview(pdfExtractedRows, opts = {}) {
    // PDF-assisted recovery ALWAYS requires explicit user review and carries provenance
    return {
      sourceFormat: 'pdf_assisted',
      authoritative: false,
      requiresExplicitReview: true,
      targetBabyId: opts.targetBabyId || null,
      candidates: (pdfExtractedRows || []).map((r, i) => ({
        ...r,
        id: stableId('pdf_rec', [opts.targetBabyId, r.at, r.type, i]),
        provenance: 'pdf_assisted_review',
        reviewed: false,
      })),
    };
  }

  function entriesEqual(a, b) {
    return (
      a.baby === b.baby &&
      (a.at === b.at || (a.legacy_id && a.legacy_id === b.id) || (a.recorded_at_raw && a.recorded_at_raw === b.at)) &&
      a.type === b.type &&
      (a.method || '') === (b.method || '') &&
      (a.ml ?? null) === (b.ml ?? null) &&
      (a.minutes ?? null) === (b.minutes ?? null) &&
      (a.pee || 'unknown') === (b.pee || 'unknown') &&
      (a.poo || 'unknown') === (b.poo || 'unknown') &&
      (a.color || '') === (b.color || '') &&
      (a.consistency || '') === (b.consistency || '') &&
      (a.temperature ?? null) === (b.temperature ?? null) &&
      (a.note || '') === (b.note || '')
    );
  }

  function reconcileStates(existingState, incomingParsed, opts = {}) {
    const existing = existingState || { babies: [], entries: [], measures: [], appointments: [], observations: [], sleepTimers: {} };
    const inc = incomingParsed.state;
    const babyMapping = opts.babyMapping || null;
    const report = {
      sourceFormat: incomingParsed.sourceFormat,
      authoritative: incomingParsed.authoritative,
      unmappedBabies: [],
      babiesMatched: 0,
      babiesAdded: 0,
      added: { entries: 0, measures: 0, appointments: 0, observations: 0 },
      skippedDuplicates: { entries: 0, measures: 0, appointments: 0, observations: 0 },
      conflicts: [],
      warnings: [...(incomingParsed.warnings || [])],
      invalidRows: [...(incomingParsed.invalidRows || [])],
    };

    // Never match babies by name alone: require exact ID match or explicit babyMapping
    const existingById = new Map((existing.babies || []).map((b) => [b.id, b]));
    const mergedBabies = [...(existing.babies || [])];
    for (const b of inc.babies || []) {
      const mappedId = babyMapping && (babyMapping[b.id] || babyMapping[b.name]);
      if (existingById.has(b.id) || (mappedId && existingById.has(mappedId))) {
        report.babiesMatched++;
      } else if (opts.allowCreateBabies !== false) {
        mergedBabies.push(b);
        existingById.set(b.id, b);
        report.babiesAdded++;
      } else {
        report.unmappedBabies.push(b);
      }
    }

    const addedItems = { entries: [], measures: [], appointments: [], observations: [] };
    function mergeCollection(key, keyFn, exactEqFn) {
      const out = [...(existing[key] || [])];
      const byId = new Map();
      for (const x of out) {
        if (x.id) byId.set(x.id, x);
        if (x.legacy_id) byId.set(x.legacy_id, x);
      }
      const bySlot = new Map(out.map((x) => [keyFn(x), x]));
      for (const item of inc[key] || []) {
        if (!item.baby) {
          report.unmappedBabies.push({ sourceBaby: item.sourceBaby, collection: key, at: item.at });
          continue;
        }
        const slot = keyFn(item);
        const dup = byId.get(item.id) || bySlot.get(slot);
        if (dup) {
          if (exactEqFn(dup, item)) {
            report.skippedDuplicates[key]++;
          } else {
            report.conflicts.push({ collection: key, existingId: dup.id, incomingId: item.id, at: item.at, existing: dup, incoming: item });
          }
        } else {
          out.push(item);
          addedItems[key].push(item);
          byId.set(item.id, item);
          bySlot.set(slot, item);
          report.added[key]++;
        }
      }
      return out;
    }

    const merged = {
      ...existing,
      babies: mergedBabies,
      sleepTimers: incomingParsed.authoritative ? { ...(existing.sleepTimers || {}), ...(inc.sleepTimers || {}) } : (existing.sleepTimers || {}),
      entries: mergeCollection('entries', (e) => `${e.baby}|${e.at}|${e.type}`, entriesEqual),
      measures: mergeCollection('measures', (m) => `${m.baby}|${m.at}`, (a, b) => (a.weight ?? null) === (b.weight ?? null) && (a.length ?? null) === (b.length ?? null) && (a.head ?? null) === (b.head ?? null) && (a.note || '') === (b.note || '')),
      appointments: mergeCollection('appointments', (a) => `${a.baby}|${a.at}|${a.title}`, (a, b) => (a.note || '') === (b.note || '')),
      observations: mergeCollection('observations', (o) => `${o.baby}|${o.at}|${o.note}`, (a, b) => (a.note || '') === (b.note || '')),
    };

    return { merged, addedItems, report };
  }

  return {
    parseCsvRows,
    parseOptionalNumber,
    normalizeDateTime,
    detectCsvKind,
    parseUniversalSource,
    buildPdfAssistedReview,
    reconcileStates,
  };
});
