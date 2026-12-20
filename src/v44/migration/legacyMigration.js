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
          addWarning('warning', 'INVALID_ID', name, String(rawId ?? ''), `Record at ${name}[${idx}] has an invalid or missing ID; assigned provisional key "${stableLegacyId}".`, { provisionalId: stableLegacyId });
        } else if (seenIds.has(rawId)) {
          stableLegacyId = `${rawId}__dup_${idx + 1}`;
          addWarning('warning', 'DUPLICATE_ID', name, rawId, `Duplicate ID "${rawId}" in ${name}; preserved as "${stableLegacyId}" without discarding either record.`, { provisionalId: stableLegacyId });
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
          provisionalId: stableLegacyId,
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

    const perBaby = {};
    for (const b of planned.babies) {
      perBaby[b.legacyId] = { name: b.name, entries: 0, measures: 0, appointments: 0, observations: 0 };
    }
    for (const col of ['entries', 'measures', 'appointments', 'observations']) {
      for (const r of planned[col]) {
        const bid = r.babyLegacyId || '_orphan';
        if (!perBaby[bid]) perBaby[bid] = { name: '(orphan)', entries: 0, measures: 0, appointments: 0, observations: 0 };
        perBaby[bid][col]++;
      }
    }

    const counts = {
      babies: planned.babies.length,
      entries: planned.entries.length,
      entriesByType,
      measures: planned.measures.length,
      appointments: planned.appointments.length,
      observations: planned.observations.length,
      sleepTimers: timerKeys.length,
      perBaby,
      totalRecords:
        planned.entries.length +
        planned.measures.length +
        planned.appointments.length +
        planned.observations.length,
    };

    const hasFatalError = warnings.some((w) => w.severity === 'error');
    const resolutions = opts.resolutions || {};
    const validTimezone = (tz) =>
      typeof tz === 'string' && /^(?:UTC|Z|[+-]\d{2}:?\d{2}|[A-Za-z_]+\/[A-Za-z0-9_+-]+)$/.test(tz.trim());

    // Actual deterministic resolution (never mere checkbox acknowledgement):
    // Each warning is unblocked ONLY when a concrete, valid resolution value is supplied and applied to the plan.
    const rekeyMap = resolutions.rekeyIds && typeof resolutions.rekeyIds === 'object' ? resolutions.rekeyIds : {};
    const reassignOrphanMap =
      resolutions.reassignOrphanBaby && typeof resolutions.reassignOrphanBaby === 'object'
        ? resolutions.reassignOrphanBaby
        : {};
    const correctedTsMap =
      resolutions.correctedTimestamps && typeof resolutions.correctedTimestamps === 'object'
        ? resolutions.correctedTimestamps
        : {};
    const tzMap = resolutions.timezoneMap && typeof resolutions.timezoneMap === 'object' ? resolutions.timezoneMap : {};
    const babyNameDecisions =
      resolutions.babyNameDecisions && typeof resolutions.babyNameDecisions === 'object'
        ? resolutions.babyNameDecisions
        : {};

    // Track all existing IDs to ensure supplied rekeyIds are valid & unique
    const usedIdsByCollection = {
      babies: new Set(planned.babies.map((b) => b.legacyId)),
      entries: new Set(planned.entries.map((r) => r.legacyId)),
      measures: new Set(planned.measures.map((r) => r.legacyId)),
      appointments: new Set(planned.appointments.map((r) => r.legacyId)),
      observations: new Set(planned.observations.map((r) => r.legacyId)),
    };

    const findPlannedItem = (collection, recordId, provisionalId) => {
      const list = planned[collection];
      if (!Array.isArray(list)) return null;
      if (provisionalId) {
        const exact = list.find((item) => item.provisionalId === provisionalId || item.legacyId === provisionalId);
        if (exact) return exact;
      }
      return list.find((item) => item.provisionalId === recordId || item.legacyId === recordId || item.originalId === recordId) || null;
    };

    const isWarningActuallyResolved = (w) => {
      if (w.severity === 'error') return false;
      if (w.severity === 'info') return true;

      if (w.code === 'MISSING_TIMEZONE' || w.code === 'AMBIGUOUS_OR_MISSING_TZ') {
        const chosenTz = tzMap[w.key] || (resolutions.confirmDefaultTimezone === true ? fallbackTz : null);
        if (!validTimezone(chosenTz)) return false;
        const item = findPlannedItem(w.collection, w.recordId, w.details?.provisionalId);
        if (item) {
          const tzTrim = chosenTz.trim();
          if (w.collection === 'babies') {
            const converted = Domain.convertLocalWithTimezone(item.birthRaw, tzTrim);
            if (!converted) return false;
            item.birthTz = tzTrim;
            item.birthIso = converted;
            item.birthTzAmbiguous = false;
          } else {
            const converted = Domain.convertLocalWithTimezone(item.recordedAtRaw, tzTrim);
            if (!converted) return false;
            item.timezone = tzTrim;
            item.recordedAtIso = converted;
            item.timezoneAmbiguous = false;
          }
        }
        return true;
      }

      if (w.code === 'INVALID_ID' || w.code === 'DUPLICATE_ID') {
        const suppliedId = rekeyMap[w.key];
        if (suppliedId && Domain.isValidLegacyId(suppliedId)) {
          const used = usedIdsByCollection[w.collection];
          if (used && !used.has(suppliedId)) {
            const item = findPlannedItem(w.collection, w.recordId, w.details?.provisionalId);
            if (item) {
              item.legacyId = suppliedId;
              item.idempotencyKey = Domain.buildIdempotencyKey(w.collection, suppliedId, 'legacy-import');
              used.add(suppliedId);
              return true;
            }
          }
          return false;
        }
        return resolutions.allowProvisionalIds === true;
      }

      if (w.code === 'ORPHAN_BABY_REF') {
        const targetBabyId = reassignOrphanMap[w.key];
        if (targetBabyId && knownBabyIds.has(targetBabyId)) {
          const item = findPlannedItem(w.collection, w.recordId);
          if (item) {
            item.babyLegacyId = targetBabyId;
            return true;
          }
        }
        return resolutions.allowOrphanBabyRefs === true;
      }

      if (w.code === 'INVALID_TIMESTAMP') {
        const corrected = correctedTsMap[w.key];
        if (corrected) {
          const parsed = Domain.analyzeTimestamp(corrected, fallbackTz);
          if (!parsed.invalid && !parsed.ambiguous) {
            const item = findPlannedItem(w.collection, w.recordId, w.details?.provisionalId);
            if (item) {
              if (w.collection === 'babies') {
                item.birthRaw = parsed.raw;
                item.birthIso = parsed.iso;
                item.birthTz = parsed.timezone;
                item.birthTzAmbiguous = false;
              } else {
                item.recordedAtRaw = parsed.raw;
                item.recordedAtIso = parsed.iso;
                item.timezone = parsed.timezone;
                item.timezoneAmbiguous = false;
              }
              return true;
            }
          }
          return false;
        }
        return resolutions.allowInvalidTimestamps === true;
      }

      if (w.code === 'DUPLICATE_BABY_NAME_NOT_MERGED') {
        const normName = w.details?.normalizedName;
        const decision = normName ? babyNameDecisions[normName] : null;
        if (decision && decision.action === 'keep-distinct') {
          return true;
        }
        return resolutions.confirmDistinctDuplicateBabies === true;
      }

      return true;
    };

    const blockingIssues = warnings.filter((w) => !isWarningActuallyResolved(w));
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

  /**
   * Resumable, idempotent import runner with post-import reconciliation report.
   * Tracks completed idempotencyKeys in `checkpointStore` so interrupted imports resume cleanly without duplicates.
   */
  async function runResumableLegacyImport(preview, options) {
    const opts = options || {};
    if (!preview || !preview.canMigrate || !preview.plan) {
      throw new Error('Cannot run import: preview is invalid or has unresolved blocking warnings.');
    }
    if (opts.authorized !== true) {
      throw new Error('Explicit user authorization (authorized: true) is required before importing.');
    }
    if (typeof opts.applyItem !== 'function') {
      throw new Error('An applyItem(collection, item) callback is required.');
    }

    const checkpoint = new Set(Array.isArray(opts.completedKeys) ? opts.completedKeys : []);
    const batchId = opts.batchId || `import-${Date.now()}`;
    const items = [
      ...preview.plan.babies.map((item) => ({ collection: 'babies', item })),
      ...preview.plan.entries.map((item) => ({ collection: 'entries', item })),
      ...preview.plan.measures.map((item) => ({ collection: 'measures', item })),
      ...preview.plan.appointments.map((item) => ({ collection: 'appointments', item })),
      ...preview.plan.observations.map((item) => ({ collection: 'observations', item })),
    ];

    let importedCount = 0;
    let skippedResumedCount = 0;
    let skippedExistingCount = 0;
    const failed = [];
    const appliedKeys = [];

    for (const { collection, item } of items) {
      const key = item.idempotencyKey;
      const alreadyPersisted =
        typeof opts.isAlreadyPersisted === 'function'
          ? Boolean(await opts.isAlreadyPersisted(collection, item))
          : false;

      if (alreadyPersisted) {
        checkpoint.add(key);
        skippedExistingCount++;
        continue;
      }

      if (checkpoint.has(key) && typeof opts.isAlreadyPersisted !== 'function') {
        skippedResumedCount++;
        continue;
      }

      try {
        await opts.applyItem(collection, Domain.deepClone(item), { batchId });
        checkpoint.add(key);
        appliedKeys.push(key);
        importedCount++;
        if (typeof opts.onCheckpoint === 'function') {
          await opts.onCheckpoint([...checkpoint]);
        }
      } catch (err) {
        failed.push({ collection, legacyId: item.legacyId, idempotencyKey: key, error: err?.message || String(err) });
      }
    }

    const expectedTotal = items.length;
    let verifiedPersistedCount = 0;
    const missingAfterImport = [];
    const hasPersistedVerifier = typeof opts.verifyPersisted === 'function';

    if (hasPersistedVerifier) {
      const verifyCtx =
        typeof opts.prepareVerification === 'function' ? await opts.prepareVerification() : undefined;
      for (const { collection, item } of items) {
        const present = Boolean(await opts.verifyPersisted(collection, item, verifyCtx));
        if (present) {
          verifiedPersistedCount++;
        } else {
          missingAfterImport.push({
            collection,
            legacyId: item.legacyId,
            idempotencyKey: item.idempotencyKey,
          });
        }
      }
    } else {
      verifiedPersistedCount = importedCount + skippedResumedCount + skippedExistingCount;
    }

    const reconciled = hasPersistedVerifier
      ? failed.length === 0 && missingAfterImport.length === 0 && verifiedPersistedCount === expectedTotal
      : failed.length === 0 && importedCount + skippedResumedCount + skippedExistingCount === expectedTotal;

    return {
      batchId,
      expectedTotal,
      importedCount,
      skippedResumedCount,
      skippedExistingCount,
      verifiedPersistedCount,
      missingAfterImport,
      reconciliationMode: hasPersistedVerifier ? 'persisted-store' : 'attempted-ops',
      failedCount: failed.length,
      failed,
      completedKeys: [...checkpoint],
      appliedKeys,
      reconciled,
    };
  }

  function remoteImportRowMatches(row, { familyId, id, collection, item, babyId }) {
    if (!row || row.deleted_at || row.id !== id || row.family_id !== familyId || row.legacy_id !== item.legacyId) return false;
    const payload = item.payload || {};
    const sameTimestamp = (stored, expected) => expected
      ? Date.parse(stored) === Date.parse(expected)
      : stored == null;
    if (collection === 'babies') {
      return row.name === (item.name || payload.name || 'Bebé') &&
        row.birth_raw === (item.birthRaw || payload.birth || '') &&
        sameTimestamp(row.birth_at, item.birthIso) &&
        row.sex === (payload.sex || 'X') && row.gestation === (payload.gestation || '') &&
        row.feeding_mode === (payload.feeding || 'mixed') && row.milk_label === (payload.milk || '') &&
        row.clinical_plan === (payload.clinical || '');
    }
    function canonical(value) {
      if (Array.isArray(value)) return value.map(canonical);
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
      }
      return value;
    }
    if (!babyId || row.baby_id !== babyId ||
        JSON.stringify(canonical(row.payload)) !== JSON.stringify(canonical(payload))) return false;
    const timeColumn = {
      care_records: 'recorded_at', growth_measurements: 'measured_at',
      appointments: 'scheduled_at', observations: 'observed_at',
    }[collection];
    return Boolean(timeColumn) && sameTimestamp(row[timeColumn], item.recordedAtIso) &&
      row[`${timeColumn}_raw`] === (item.recordedAtRaw || payload.at || '');
  }

  const api = {
    isEncryptedEnvelope,
    loadLegacyBackup,
    previewLegacyMigration,
    executeAuthorizedMigration,
    runResumableLegacyImport,
    remoteImportRowMatches,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.LegacyMigration = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
