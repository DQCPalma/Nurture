/* Nurture V5.5 — Universal Legacy Migration & Reconciliation Engine.
 * Supports: .fcbackup, .vault.csv (AES-256-GCM), legacy JSON, detailed Nurture CSV,
 * growth CSV, and appointments CSV. Never imports daily summary CSVs as care events.
 */
(function (root, factory) {
  const mod = factory(typeof require === 'function' ? require('./legacyMigration.js') : root.NurtureLegacyMigration);
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.NurtureUniversalMigration = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (legacy) {
  'use strict';

  function parseCsvRows(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!clean) return [];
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
    if (!s || s === '—' || s === '-' || /^n\/a$/i.test(s)) return null;
    const n = Number(s.replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function mapDiaperStatus(v) {
    const s = String(v ?? '').trim().toLowerCase();
    if (!s || s === 'não registado' || s === 'unknown') return 'unknown';
    if (s === 'sim' || s === 'yes') return 'yes';
    if (s === 'não' || s === 'no') return 'no';
    if (s === 'pouco' || s === 'little') return 'little';
    if (s === 'duvidoso' || s === 'uncertain') return 'uncertain';
    return 'unknown';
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
    const h = headers.map((x) => x.toLowerCase());
    if (h.includes('tomas') && h.some((x) => x.includes('leite')) && !h.includes('tipo')) {
      return 'daily_summary_unsupported';
    }
    if (h.some((x) => x.includes('data/hora') || x === 'at') && h.includes('tipo')) {
      return 'detailed_records_csv';
    }
    if (h.some((x) => x.includes('peso')) && (h.some((x) => x.includes('compr')) || h.some((x) => x.includes('pc')))) {
      return 'growth_csv';
    }
    if (h.some((x) => x.includes('título') || x === 'title') && h.some((x) => x.includes('data'))) {
      return 'appointments_csv';
    }
    return 'unknown_csv';
  }

  async function parseUniversalSource(rawText, opts = {}) {
    const text = String(rawText || '').trim();
    if (!text) throw new Error('Empty backup source');
    const babyId = opts.targetBabyId || 'legacy-baby-1';

    // 1. Encrypted (.fcbackup / .vault.csv) or Legacy JSON
    if (text.startsWith('{')) {
      const parsed = JSON.parse(text);
      if (legacy && legacy.isEncryptedEnvelope(parsed)) {
        const loaded = await legacy.loadLegacyBackup(text, { password: opts.password, vault: opts.vault });
        return {
          sourceFormat: opts.fileName && /\.vault\.csv$/i.test(opts.fileName) ? 'encrypted_vault_csv' : 'encrypted_fcbackup',
          authoritative: true,
          state: loaded.state || loaded,
        };
      }
      if (parsed && parsed.version === 1 && Array.isArray(parsed.babies)) {
        return { sourceFormat: 'legacy_json', authoritative: true, state: parsed };
      }
      throw new Error('Unrecognized JSON backup format');
    }

    // 2. CSV formats
    const rows = parseCsvRows(text);
    if (rows.length < 2) throw new Error('CSV has no data rows');
    const kind = detectCsvKind(rows[0]);
    if (kind === 'daily_summary_unsupported') {
      throw new Error('Daily summary CSV cannot be imported as individual care events');
    }
    const headers = rows[0].map((x) => x.toLowerCase());
    const idx = (pred) => headers.findIndex(pred);

    const state = {
      version: 1,
      active: babyId,
      babies: opts.existingBaby ? [opts.existingBaby] : [],
      entries: [],
      measures: [],
      appointments: [],
      observations: [],
      sleepTimers: {},
    };

    if (kind === 'detailed_records_csv') {
      const iAt = idx((h) => h.includes('data'));
      const iType = idx((h) => h === 'tipo');
      const iMethod = idx((h) => h.includes('método') || h === 'method');
      const iMl = idx((h) => h === 'ml');
      const iMin = idx((h) => h.includes('min'));
      const iPee = idx((h) => h === 'xixi' || h === 'pee');
      const iPoo = idx((h) => h === 'cocó' || h === 'poo');
      const iNote = idx((h) => h === 'nota' || h === 'note');
      for (const r of rows.slice(1)) {
        const at = r[iAt]; const type = r[iType];
        if (!at || !type) continue;
        const ml = parseOptionalNumber(r[iMl]);
        const minutes = parseOptionalNumber(r[iMin]);
        state.entries.push({
          id: stableId('csv_rec', [babyId, at, type, ml, minutes, r[iNote]]),
          baby: babyId,
          at,
          type,
          method: r[iMethod] || undefined,
          ml: type === 'feed' ? ml : undefined,
          minutes: type === 'sleep' ? minutes : undefined,
          pee: mapDiaperStatus(r[iPee]),
          poo: mapDiaperStatus(r[iPoo]),
          note: r[iNote] || '',
          provenance: 'detailed_records_csv',
        });
      }
      return { sourceFormat: kind, authoritative: false, state };
    }

    if (kind === 'growth_csv') {
      const iAt = idx((h) => h.includes('data'));
      const iW = idx((h) => h.includes('peso'));
      const iL = idx((h) => h.includes('compr'));
      const iH = idx((h) => h === 'pc cm' || h.includes('pc'));
      const iN = idx((h) => h === 'nota' || h === 'note');
      for (const r of rows.slice(1)) {
        const at = r[iAt];
        if (!at) continue;
        const weight = parseOptionalNumber(r[iW]);
        const length = parseOptionalNumber(r[iL]);
        const head = parseOptionalNumber(r[iH]);
        state.measures.push({
          id: stableId('csv_gro', [babyId, at, weight, length, head]),
          baby: babyId,
          at,
          weight,
          length,
          head,
          note: r[iN] || '',
          provenance: 'growth_csv',
        });
      }
      return { sourceFormat: kind, authoritative: false, state };
    }

    if (kind === 'appointments_csv') {
      const iAt = idx((h) => h.includes('data'));
      const iTitle = idx((h) => h.includes('título') || h === 'title');
      const iN = idx((h) => h === 'nota' || h === 'note');
      for (const r of rows.slice(1)) {
        const at = r[iAt]; const title = r[iTitle];
        if (!at || !title) continue;
        state.appointments.push({
          id: stableId('csv_apt', [babyId, at, title]),
          baby: babyId,
          at,
          title,
          note: r[iN] || '',
          provenance: 'appointments_csv',
        });
      }
      return { sourceFormat: kind, authoritative: false, state };
    }

    throw new Error('Unsupported CSV format');
  }

  function reconcileStates(existingState, incomingParsed) {
    const existing = existingState || { babies: [], entries: [], measures: [], appointments: [], observations: [] };
    const inc = incomingParsed.state;
    const report = {
      sourceFormat: incomingParsed.sourceFormat,
      authoritative: incomingParsed.authoritative,
      babiesMatched: 0,
      babiesAdded: 0,
      added: { entries: 0, measures: 0, appointments: 0, observations: 0 },
      skippedDuplicates: { entries: 0, measures: 0, appointments: 0, observations: 0 },
      conflicts: [],
    };

    const existingBabyIds = new Set((existing.babies || []).map((b) => b.id));
    const mergedBabies = [...(existing.babies || [])];
    for (const b of inc.babies || []) {
      if (existingBabyIds.has(b.id) || mergedBabies.some((x) => x.name && b.name && x.name.toLowerCase() === b.name.toLowerCase())) {
        report.babiesMatched++;
      } else {
        mergedBabies.push(b);
        report.babiesAdded++;
      }
    }

    function mergeCollection(key, sigFn) {
      const out = [...(existing[key] || [])];
      const byId = new Map(out.map((x) => [x.id, x]));
      const bySig = new Map(out.map((x) => [sigFn(x), x]));
      for (const item of inc[key] || []) {
        const sig = sigFn(item);
        const dup = byId.get(item.id) || bySig.get(sig);
        if (dup) {
          if (key === 'measures' && (dup.weight !== item.weight || dup.length !== item.length)) {
            report.conflicts.push({ collection: key, existingId: dup.id, incomingId: item.id, at: item.at });
          } else {
            report.skippedDuplicates[key]++;
          }
        } else {
          out.push(item);
          byId.set(item.id, item);
          bySig.set(sig, item);
          report.added[key]++;
        }
      }
      return out;
    }

    const merged = {
      ...existing,
      babies: mergedBabies,
      entries: mergeCollection('entries', (e) => `${e.baby}|${e.at}|${e.type}|${e.ml ?? ''}|${e.minutes ?? ''}`),
      measures: mergeCollection('measures', (m) => `${m.baby}|${m.at}`),
      appointments: mergeCollection('appointments', (a) => `${a.baby}|${a.at}|${a.title}`),
      observations: mergeCollection('observations', (o) => `${o.baby}|${o.at}|${o.note}`),
    };

    return { merged, report };
  }

  return { parseCsvRows, parseOptionalNumber, detectCsvKind, parseUniversalSource, reconcileStates };
});
