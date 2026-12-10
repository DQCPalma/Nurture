/* Nurture V4.4 — Safe Legacy Backup Migration Module
 *
 * Guarantees:
 * - Preserves original identifiers, raw timestamps, and ALL payload fields.
 * - Preserves all supported record categories (babies, entries, measures, appointments, observations, sleepTimers).
 * - Never silently merges babies based on their names.
 * - Never silently discards records solely because they share timestamps.
 * - Flags ambiguous timestamps, missing timezone info, invalid/duplicate IDs, and orphan baby refs.
 * - Read-only preview; never mutates original input; never uploads without explicit authorization.
 * - Supports encrypted FCVault backups (format: 'francisco-encrypted', version: 1).
 */
(function (root) {
  'use strict';

  const Domain =
    typeof module !== 'undefined' && module.exports
      ? require('../domain/schema.js')
      : root.NurtureV44 && root.NurtureV44.Domain;

  function isEncryptedEnvelope(input) {
    return Boolean(
      input &&
      typeof input === 'object' &&
      input.format === Domain.ENCRYPTED_FORMAT &&
      input.version === 1
    );
  }

  /**
   * Resolves plain or encrypted backup input into a cloned legacy state without mutating input.
   */
  async function loadLegacyBackup(input, options) {
    const opts = options || {};
    let parsed = input;
    if (typeof input === 'string') {
      parsed = JSON.parse(input);
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Legacy backup must be a JSON object or JSON string.');
    }

    if (isEncryptedEnvelope(parsed)) {
      const vault = opts.vault || (typeof root !== 'undefined' ? root.FCVault : null);
      if (!vault || typeof vault.open !== 'function') {
        throw new Error('Encrypted backup detected, but FCVault decryptor is unavailable.');
      }
      if (!opts.password) {
        throw new Error('Password is required to preview an encrypted backup.');
      }
      const decrypted = await vault.open(Domain.deepClone(parsed), opts.password);
      return {
        encrypted: true,
        sourceFormat: 'francisco-encrypted-v1',
        state: Domain.deepClone(decrypted),
      };
    }

    return {
      encrypted: false,
      sourceFormat: 'nurture-legacy-json-v1',
      state: Domain.deepClone(parsed),
    };
  }

  /**
   * Read-only migration preview with record counts, validation warnings, and dry-run plan.
   * Never mutates source input and never performs network calls.
   */
  async function previewLegacyMigration(input, options) {
    const opts = options || {};
    const warnings = [];
    const addWarning = (severity, code, collection, recordId, message, details) => {
      const recId = recordId === undefined ? null : recordId;
      warnings.push({
        key: `${code}:${collection}:${recId ?? 'root'}`,
        severity,
        code,
        collection,
        recordId: recId,
        message,
        ...(details ? { details } : {}),
      });
    };

    const loaded = await loadLegacyBackup(input, opts);
    const src = loaded.state;

    if (!src || src.version !== 1 || !Array.isArray(src.babies)) {
      addWarning('error', 'INVALID_LEGACY_SCHEMA', 'root', null, 'Backup is missing version=1 or babies array.');
      return {
        ok: false,
        canMigrate: false,
        encrypted: loaded.encrypted,
        sourceFormat: loaded.sourceFormat,
        authorizedToUpload: false,
        counts: { babies: 0, entries: 0, entriesByType: {}, measures: 0, appointments: 0, observations: 0, sleepTimers: 0, totalRecords: 0 },
        warnings,
        plan: null,
      };
    }

    const fallbackTz = opts.defaultTimezone || null;
    const collections = ['entries', 'measures', 'appointments', 'observations'];
    for (const c of collections) {
      if (src[c] !== undefined && !Array.isArray(src[c])) {
        addWarning('error', 'INVALID_COLLECTION_TYPE', c, null, `Collection "${c}" is not an array.`);
      }
    }

    // 1. Inspect babies — NEVER silently merge babies sharing the same name
    const babyIdsSeen = new Set();
    const babyNameBuckets = new Map();
    const plannedBabies = [];
    const knownBabyIds = new Set();

    src.babies.forEach((rawBaby, idx) => {
      const b = Domain.deepClone(rawBaby || {});
      const rawId = b.id;
      let stableLegacyId = rawId;

      if (!Domain.isValidLegacyId(rawId)) {
        stableLegacyId = `invalid_baby_${idx + 1}`;
        addWarning('warning', 'INVALID_ID', 'babies', String(rawId ?? ''), `Baby at index ${idx} has an invalid or missing ID; assigned provisional legacy key "${stableLegacyId}" without altering source.`);
      } else if (babyIdsSeen.has(rawId)) {
        stableLegacyId = `${rawId}__dup_${idx + 1}`;
        addWarning('warning', 'DUPLICATE_ID', 'babies', rawId, `Duplicate baby ID "${rawId}" detected; kept distinct as "${stableLegacyId}" without silently merging.`);
      } else {
        babyIdsSeen.add(rawId);
      }

      knownBabyIds.add(rawId);
      const normName = Domain.normalizeBabyName(b.name);
      if (normName) {
        if (!babyNameBuckets.has(normName)) babyNameBuckets.set(normName, []);
        babyNameBuckets.get(normName).push({ index: idx, id: rawId, name: b.name });
      }

      const birthInfo = Domain.analyzeTimestamp(b.birth, fallbackTz);
      if (birthInfo.invalid) {
        addWarning('warning', 'INVALID_TIMESTAMP', 'babies', stableLegacyId, `Baby "${b.name || stableLegacyId}" has an invalid or missing birth timestamp ("${birthInfo.raw}").`);
      } else if (birthInfo.missingTimezone || birthInfo.ambiguous) {
        addWarning('warning', 'MISSING_TIMEZONE', 'babies', stableLegacyId, `Baby "${b.name || stableLegacyId}" birth timestamp "${birthInfo.raw}" lacks timezone offset; preserved raw value.`, { reason: birthInfo.reason });
      }

      plannedBabies.push({
        legacyId: stableLegacyId,
        originalId: rawId ?? null,
        name: b.name ?? '',
        birthRaw: birthInfo.raw,
        birthIso: birthInfo.iso,
        birthTz: birthInfo.timezone,
        birthTzAmbiguous: birthInfo.ambiguous,
        payload: b, // Preserves every legacy field (clinical, interval, limit, alarm, early, etc.)
        idempotencyKey: Domain.buildIdempotencyKey('babies', stableLegacyId, 'legacy-import'),
      });
    });

    for (const [normName, list] of babyNameBuckets.entries()) {
      if (list.length > 1) {
        addWarning(
          'warning',
          'DUPLICATE_BABY_NAME_NOT_MERGED',
          'babies',
          list.map((x) => x.id).join(','),
          `${list.length} baby profiles share the name "${list[0].name}". They will NOT be silently merged; confirm identity explicitly before cloud import.`,
          { normalizedName: normName, ids: list.map((x) => x.id) }
        );
      }
    }

    // 2. Helper to inspect record collections without ever discarding shared-timestamp records
    const entriesByType = {};
    const planned = {
      babies: plannedBabies,
      entries: [],
      measures: [],
      appointments: [],
      observations: [],
      sleepTimers: {},
    };

    function inspectCollection(name, rawList) {
      const list = Array.isArray(rawList) ? rawList : [];
      const seenIds = new Set();
      const timestampBuckets = new Map();

      list.forEach((rawRec, idx) => {
        const rec = Domain.deepClone(rawRec || {});
        const rawId = rec.id;
        let stableLegacyId = rawId;

        if (!Domain.isValidLegacyId(rawId)) {
          stableLegacyId = `invalid_${name}_${idx + 1}`;
          addWarning('warning', 'INVALID_ID', name, String(rawId ?? ''), `Record at ${name}[${idx}] has an invalid or missing ID; assigned provisional key "${stableLegacyId}".`);
        } else if (seenIds.has(rawId)) {
          stableLegacyId = `${rawId}__dup_${idx + 1}`;
          addWarning('warning', 'DUPLICATE_ID', name, rawId, `Duplicate ID "${rawId}" in ${name}; preserved as "${stableLegacyId}" without discarding either record.`);
        } else {
          seenIds.add(rawId);
        }

        if (rec.baby && !knownBabyIds.has(rec.baby)) {
          addWarning('warning', 'ORPHAN_BABY_REF', name, stableLegacyId, `Record references unknown baby ID "${rec.baby}".`);
        }

        const tsInfo = Domain.analyzeTimestamp(rec.at, fallbackTz);
        if (tsInfo.invalid) {
          addWarning('warning', 'INVALID_TIMESTAMP', name, stableLegacyId, `Record "${stableLegacyId}" has invalid/missing timestamp ("${tsInfo.raw}").`);
        } else if (tsInfo.missingTimezone || tsInfo.ambiguous) {
          addWarning('warning', 'AMBIGUOUS_OR_MISSING_TZ', name, stableLegacyId, `Timestamp "${tsInfo.raw}" in ${name} has no timezone offset; raw value preserved for explicit review.`, { reason: tsInfo.reason });
        }

        const recType = name === 'entries' ? String(rec.type || 'unknown') : name;
        if (name === 'entries') {
          entriesByType[recType] = (entriesByType[recType] || 0) + 1;
          if (!Domain.KNOWN_ENTRY_TYPES.includes(recType)) {
            addWarning('info', 'EXTENDED_RECORD_TYPE', name, stableLegacyId, `Record uses non-standard type "${recType}"; preserved intact in payload.`);
          }
        }

        // Track shared timestamps (same baby + type + raw timestamp) — NEVER discard
        const tsKey = [rec.baby || '', recType, tsInfo.raw].join('|');
        if (tsInfo.raw) {
          if (!timestampBuckets.has(tsKey)) timestampBuckets.set(tsKey, []);
          timestampBuckets.get(tsKey).push(stableLegacyId);
        }

        planned[name].push({
          legacyId: stableLegacyId,
          originalId: rawId ?? null,
          babyLegacyId: rec.baby ?? null,
          recordType: recType,
          recordedAtRaw: tsInfo.raw,
          recordedAtIso: tsInfo.iso,
          timezone: tsInfo.timezone,
          timezoneAmbiguous: tsInfo.ambiguous,
          payload: rec, // Full original record preserved losslessly
          idempotencyKey: Domain.buildIdempotencyKey(name, stableLegacyId, 'legacy-import'),
        });
      });

      for (const [tsKey, ids] of timestampBuckets.entries()) {
        if (ids.length > 1) {
          addWarning(
            'info',
            'SHARED_TIMESTAMP_PRESERVED',
            name,
            ids.join(','),
            `${ids.length} records in "${name}" share timestamp signature (${tsKey}); all records are preserved and never silently discarded.`,
            { recordIds: ids }
          );
        }
      }
    }

    inspectCollection('entries', src.entries);
    inspectCollection('measures', src.measures);
    inspectCollection('appointments', src.appointments);
    inspectCollection('observations', src.observations);

    // 3. Preserve sleepTimers
    const rawTimers = src.sleepTimers && typeof src.sleepTimers === 'object' ? Domain.deepClone(src.sleepTimers) : {};
    const timerKeys = Object.keys(rawTimers);
    planned.sleepTimers = rawTimers;

    const counts = {
      babies: planned.babies.length,
      entries: planned.entries.length,
      entriesByType,
      measures: planned.measures.length,
      appointments: planned.appointments.length,
      observations: planned.observations.length,
      sleepTimers: timerKeys.length,
      totalRecords:
        planned.entries.length +
        planned.measures.length +
        planned.appointments.length +
        planned.observations.length,
    };

    const hasFatalError = warnings.some((w) => w.severity === 'error');
    const resolutions = opts.resolutions || {};

    // Block ambiguous legacy imports until duplicate IDs, orphan references, duplicate baby names,
    // and missing/invalid timezone issues are explicitly resolved by the user.
    const BLOCKING_CODES = {
      INVALID_ID: () => resolutions.allowProvisionalIds === true,
      DUPLICATE_ID: () => resolutions.allowProvisionalIds === true,
      ORPHAN_BABY_REF: () => resolutions.allowOrphanBabyRefs === true,
      DUPLICATE_BABY_NAME_NOT_MERGED: () => resolutions.confirmDistinctDuplicateBabies === true,
      MISSING_TIMEZONE: () => Boolean(fallbackTz && resolutions.confirmDefaultTimezone === true),
      AMBIGUOUS_OR_MISSING_TZ: () => Boolean(fallbackTz && resolutions.confirmDefaultTimezone === true),
      INVALID_TIMESTAMP: () => resolutions.allowInvalidTimestamps === true,
    };

    const resolvedKeys = new Set(
      Array.isArray(resolutions.resolvedWarningKeys)
        ? resolutions.resolvedWarningKeys
        : resolutions.resolvedWarningKeys && typeof resolutions.resolvedWarningKeys === 'object'
          ? Object.keys(resolutions.resolvedWarningKeys).filter((k) => resolutions.resolvedWarningKeys[k] === true)
          : []
    );

    const blockingIssues = warnings.filter((w) => {
      if (w.severity === 'error') return true;
      if (resolvedKeys.has(w.key)) return false;
      const resolver = BLOCKING_CODES[w.code];
      return resolver ? !resolver() : false;
    });

    const requiresResolution = blockingIssues.length > 0;

    return {
      ok: !hasFatalError,
      canMigrate: !hasFatalError && !requiresResolution,
      requiresResolution,
      blockingIssues,
      encrypted: loaded.encrypted,
      sourceFormat: loaded.sourceFormat,
      authorizedToUpload: false, // Always false until user explicitly authorizes upload
      counts,
      warnings,
      plan: planned,
    };
  }

  /**
   * Executes an upload ONLY when all blocking ambiguities are resolved,
   * explicit user authorization is granted, and an uploader adapter is provided.
   * Never mutates the preview or original backup.
   */
  async function executeAuthorizedMigration(preview, options) {
    const opts = options || {};
    if (!preview || !preview.plan || !preview.ok) {
      throw new Error('Cannot migrate: preview is invalid or contains fatal schema errors.');
    }
    if (preview.requiresResolution || !preview.canMigrate) {
      const codes = [...new Set((preview.blockingIssues || []).map((i) => i.code))].join(', ');
      throw new Error(`Ambiguous legacy import blocked until resolved: ${codes || 'unresolved warnings'}.`);
    }
    if (opts.authorized !== true) {
      throw new Error('Explicit user authorization (authorized: true) is required before uploading any data.');
    }
    if (typeof opts.uploader !== 'function') {
      throw new Error('An explicit uploader transport function is required.');
    }
    const payloadCopy = Domain.deepClone(preview.plan);
    const result = await opts.uploader(payloadCopy, {
      sourceFormat: preview.sourceFormat,
      counts: Domain.deepClone(preview.counts),
    });
    return {
      uploaded: true,
      counts: Domain.deepClone(preview.counts),
      result,
    };
  }

  const api = {
    isEncryptedEnvelope,
    loadLegacyBackup,
    previewLegacyMigration,
    executeAuthorizedMigration,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.LegacyMigration = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
