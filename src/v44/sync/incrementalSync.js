/* Nurture V4.4 — Incremental Synchronization Engine
 * Uses stable identifiers, monotonic revisions, deletion tombstones, and idempotency keys.
 * Decoupled from transport so V4.5 can plug in Supabase RPCs without changing domain logic.
 */
(function (root) {
  'use strict';

  const Domain =
    typeof module !== 'undefined' && module.exports
      ? require('../domain/schema.js')
      : root.NurtureV44 && root.NurtureV44.Domain;

  function createIncrementalSyncEngine(options) {
    const opts = options || {};
    let status = opts.initialStatus || 'local-only';
    let lastPulledRevision = Number(opts.lastPulledRevision || 0);
    const outbox = [];
    const seenIdempotencyKeys = new Set();
    const records = new Map(); // key: `${collection}:${recordId}` -> { ...record, revision, deletedAt }

    function recordKey(collection, recordId) {
      return `${collection}:${recordId}`;
    }

    function enqueue(opInput) {
      const op = Domain.createSyncOp(opInput);
      if (seenIdempotencyKeys.has(op.idempotencyKey)) {
        return { enqueued: false, duplicate: true, op };
      }
      seenIdempotencyKeys.add(op.idempotencyKey);
      outbox.push(op);
      return { enqueued: true, duplicate: false, op };
    }

    function applyRemoteBatch(batch) {
      if (!batch || !Array.isArray(batch.changes)) {
        throw new Error('Remote batch must include a changes array.');
      }
      let applied = 0;
      let tombstoned = 0;
      let skippedStale = 0;

      for (const change of batch.changes) {
        const key = recordKey(change.collection, change.recordId);
        const existing = records.get(key);
        const nextRev = Number(change.revision || 0);

        if (existing && existing.revision >= nextRev) {
          skippedStale++;
          continue;
        }

        records.set(key, {
          collection: change.collection,
          recordId: change.recordId,
          revision: nextRev,
          deletedAt: change.deletedAt || null,
          payload: change.deletedAt ? null : Domain.deepClone(change.payload || {}),
        });
        applied++;
        if (change.deletedAt) tombstoned++;
        if (nextRev > lastPulledRevision) lastPulledRevision = nextRev;
      }

      if (typeof batch.latestRevision === 'number' && batch.latestRevision > lastPulledRevision) {
        lastPulledRevision = batch.latestRevision;
      }

      return { applied, tombstoned, skippedStale, lastPulledRevision };
    }

    async function flushOutbox(transport) {
      if (typeof transport !== 'function') {
        throw new Error('A sync transport function is required to flush outbox.');
      }
      if (!outbox.length) {
        return { pushed: 0, remaining: 0 };
      }
      status = 'syncing';
      try {
        const batch = Domain.deepClone(outbox);
        const res = await transport(batch);
        outbox.length = 0;
        if (res && typeof res.latestRevision === 'number' && res.latestRevision > lastPulledRevision) {
          lastPulledRevision = res.latestRevision;
        }
        status = opts.simulated ? 'synced-simulated' : 'synced';
        return { pushed: batch.length, remaining: 0, latestRevision: lastPulledRevision };
      } catch (err) {
        status = 'offline';
        throw err;
      }
    }

    function getActiveRecords(collection) {
      const out = [];
      for (const item of records.values()) {
        if (item.deletedAt) continue;
        if (collection && item.collection !== collection) continue;
        out.push(Domain.deepClone(item));
      }
      return out;
    }

    function getTombstones(collection) {
      const out = [];
      for (const item of records.values()) {
        if (!item.deletedAt) continue;
        if (collection && item.collection !== collection) continue;
        out.push(Domain.deepClone(item));
      }
      return out;
    }

    function getSnapshot() {
      return {
        status,
        lastPulledRevision,
        pendingOutboxCount: outbox.length,
        activeRecordCount: getActiveRecords().length,
        tombstoneCount: getTombstones().length,
      };
    }

    return {
      enqueue,
      applyRemoteBatch,
      flushOutbox,
      getActiveRecords,
      getTombstones,
      getSnapshot,
      setStatus(next) {
        status = next;
      },
    };
  }

  const api = { createIncrementalSyncEngine };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.IncrementalSync = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
