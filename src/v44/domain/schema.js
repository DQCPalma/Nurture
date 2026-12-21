/* Nurture V4.4 — Domain schema, categories, timestamp validation and sync op helpers.
 * Pure deterministic logic; zero network or UI dependencies.
 */
(function (root) {
  'use strict';

  const LEGACY_STORAGE_KEY = 'francisco-care-v1';
  const LEGACY_FAMILY_KEY = 'francisco.family.v2';
  const ENCRYPTED_FORMAT = 'francisco-encrypted';
  const KNOWN_ENTRY_TYPES = ['feed', 'diaper', 'sleep', 'health', 'food', 'memory'];
  const SAFE_ID_RE = /^[a-zA-Z0-9._:-]{1,120}$/;
  const ISO_TZ_RE = /(?:Z|[+-]\d{2}:?\d{2})$/i;
  const NAIVE_LOCAL_DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/;
  const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

  function deepClone(value) {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value));
  }

  function isValidLegacyId(id) {
    return typeof id === 'string' && SAFE_ID_RE.test(id);
  }

  function normalizeBabyName(name) {
    return String(name || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toLowerCase();
  }

  /**
   * Inspects a timestamp string without altering the raw value.
   * Flags missing timezone information, date-only values, or unparseable timestamps.
   */
  function analyzeTimestamp(raw, fallbackTimezone) {
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      return {
        raw: '',
        iso: null,
        timezone: null,
        missingTimezone: true,
        ambiguous: true,
        invalid: true,
        reason: 'missing_timestamp',
      };
    }

    const text = String(raw).trim();
    const hasExplicitTz = ISO_TZ_RE.test(text);
    const isNaiveLocal = NAIVE_LOCAL_DT_RE.test(text);
    const isDateOnly = DATE_ONLY_RE.test(text);

    const parsed = new Date(text);
    if (Number.isNaN(parsed.getTime())) {
      return {
        raw: text,
        iso: null,
        timezone: null,
        missingTimezone: true,
        ambiguous: true,
        invalid: true,
        reason: 'invalid_timestamp',
      };
    }

    if (hasExplicitTz) {
      const tzMatch = text.match(ISO_TZ_RE);
      return {
        raw: text,
        iso: parsed.toISOString(),
        timezone: tzMatch ? tzMatch[0].toUpperCase() : 'UTC',
        missingTimezone: false,
        ambiguous: false,
        invalid: false,
        reason: null,
      };
    }

    if (isNaiveLocal || isDateOnly) {
      return {
        raw: text,
        iso: null, // Do not invent a UTC instant when timezone is missing
        timezone: fallbackTimezone || null,
        missingTimezone: true,
        ambiguous: true,
        invalid: false,
        reason: isDateOnly ? 'date_only_missing_time_and_tz' : 'naive_local_missing_timezone',
      };
    }

    return {
      raw: text,
      iso: null,
      timezone: fallbackTimezone || null,
      missingTimezone: true,
      ambiguous: true,
      invalid: false,
      reason: 'non_iso_ambiguous_timestamp',
    };
  }

  /**
   * Deterministically converts a naive local timestamp (YYYY-MM-DDTHH:mm[:ss]) + explicit timezone
   * (UTC, Z, ±HH:MM, or IANA zone like Europe/Lisbon) into a UTC ISO-8601 string, preserving raw text.
   */
  function convertLocalWithTimezone(rawLocal, tz) {
    if (!rawLocal || !tz) return null;
    const text = String(rawLocal).trim();
    const zone = String(tz).trim();
    if (ISO_TZ_RE.test(text)) {
      const d = new Date(text);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    if (!m) return null;
    const [, y, mo, da, hh = '00', mi = '00', ss = '00'] = m;

    if (zone === 'Z' || zone.toUpperCase() === 'UTC') {
      return new Date(`${y}-${mo}-${da}T${hh}:${mi}:${ss}Z`).toISOString();
    }
    const offMatch = zone.match(/^([+-])(\d{2}):?(\d{2})$/);
    if (offMatch) {
      const normOff = `${offMatch[1]}${offMatch[2]}:${offMatch[3]}`;
      const d = new Date(`${y}-${mo}-${da}T${hh}:${mi}:${ss}${normOff}`);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }

    // IANA timezone conversion via Intl.DateTimeFormat (2-pass handles DST transitions accurately)
    try {
      const wallUtcMs = Date.UTC(+y, +mo - 1, +da, +hh, +mi, +ss);
      const fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone: zone,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hourCycle: 'h23',
      });
      const partsToUtcMs = (ms) => {
        const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
        return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
      };
      let guess = wallUtcMs;
      for (let i = 0; i < 2; i++) {
        const diff = partsToUtcMs(guess) - wallUtcMs;
        guess -= diff;
      }
      return new Date(guess).toISOString();
    } catch {
      return null;
    }
  }

  /**
   * Detailed DST-aware local-to-UTC inspection:
   * - Detects nonexistent local times (spring-forward gap, e.g., 2026-03-29T01:30 in Europe/Lisbon).
   * - Detects ambiguous local times (fall-back fold, e.g., 2026-10-25T01:30 in Europe/Lisbon).
   */
  function inspectLocalWithTimezone(rawLocal, tz) {
    const iso = convertLocalWithTimezone(rawLocal, tz);
    if (!iso) return { iso: null, dstNonexistent: false, dstAmbiguous: false };
    const text = String(rawLocal).trim();
    const zone = String(tz).trim();
    const m = text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (!m || zone === 'Z' || zone.toUpperCase() === 'UTC' || /^[+-]\d{2}:?\d{2}$/.test(zone)) {
      return { iso, dstNonexistent: false, dstAmbiguous: false };
    }
    const [, y, mo, da, hh, mi, ss = '00'] = m;
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23',
    });
    const render = (ms) => {
      const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
      return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}`;
    };
    const targetWall = `${y}-${mo}-${da}T${hh}:${mi}:${ss}`;
    const baseMs = new Date(iso).getTime();
    const rendered = render(baseMs);
    const dstNonexistent = rendered !== targetWall;
    // Check 1 hour earlier and 1 hour later for DST fall-back fold (two UTC instants mapping to same wall time)
    const dstAmbiguous =
      !dstNonexistent && (render(baseMs - 3600000) === targetWall || render(baseMs + 3600000) === targetWall);
    return { iso, dstNonexistent, dstAmbiguous };
  }

  function buildIdempotencyKey(collection, recordId, revisionTag) {
    return ['v44', collection, String(recordId || 'unknown'), String(revisionTag || '1')].join(':');
  }

  function createSyncOp({ collection, recordId, action, payload, revision, deletedAt, idempotencyKey }) {
    return {
      collection,
      recordId,
      action: action === 'delete' ? 'delete' : 'upsert',
      revision: typeof revision === 'number' ? revision : 0,
      deletedAt: action === 'delete' ? (deletedAt || new Date().toISOString()) : null,
      idempotencyKey: idempotencyKey || buildIdempotencyKey(collection, recordId, revision || Date.now()),
      payload: payload ? deepClone(payload) : null,
    };
  }

  /**
   * Validates numeric quantities, timestamps, and baby ownership before local/cloud mutation.
   * Returns { valid: boolean, errors: string[] }.
   */
  function validateCareRecordInput(input, ownedBabyIds) {
    const errors = [];
    const rec = input || {};
    const checkNum = (val, label, min, max) => {
      if (val === null || val === undefined || val === '') return;
      const n = Number(val);
      if (!Number.isFinite(n) || n < min || n > max) {
        errors.push(`${label} deve estar entre ${min} e ${max}.`);
      }
    };

    if (ownedBabyIds && Array.isArray(ownedBabyIds)) {
      if (!rec.baby_id || !ownedBabyIds.includes(rec.baby_id)) {
        errors.push('O registo tem de pertencer a um perfil de bebé válido desta família.');
      }
    }

    const tsRaw = rec.recorded_at || rec.recorded_at_raw || rec.measured_at || rec.measured_at_raw || rec.scheduled_at || rec.observed_at;
    if (tsRaw !== undefined) {
      const parsed = new Date(String(tsRaw));
      if (!tsRaw || Number.isNaN(parsed.getTime())) {
        errors.push('Data/hora inválida.');
      }
    }

    const p = rec.payload && typeof rec.payload === 'object' ? rec.payload : rec;
    checkNum(p.ml, 'Quantidade (ml)', 1, 1500);
    checkNum(p.minutes, 'Duração (min)', 1, 1440);
    checkNum(p.temperature, 'Temperatura (°C)', 33, 43);
    checkNum(rec.weight_g ?? p.weight_g ?? p.weight, 'Peso (g)', 300, 30000);
    checkNum(rec.length_cm ?? p.length_cm ?? p.length, 'Comprimento (cm)', 25, 150);
    checkNum(rec.head_cm ?? p.head_cm ?? p.head, 'Perímetro cefálico (cm)', 20, 70);

    return { valid: errors.length === 0, errors };
  }

  const api = {
    LEGACY_STORAGE_KEY,
    LEGACY_FAMILY_KEY,
    ENCRYPTED_FORMAT,
    KNOWN_ENTRY_TYPES,
    deepClone,
    isValidLegacyId,
    normalizeBabyName,
    analyzeTimestamp,
    convertLocalWithTimezone,
    inspectLocalWithTimezone,
    buildIdempotencyKey,
    createSyncOp,
    validateCareRecordInput,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.Domain = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
