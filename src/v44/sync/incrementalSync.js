/* Nurture V4.5 — Incremental Synchronization Engine
 * Fixes from V4.4 CTO review:
 * - Persists offline outbox, pull cursor, and local state via injected persistence adapter (IndexedDB/memory).
 * - Removes ONLY explicitly acknowledged operations; preserves operations enqueued during an active sync.
 * - Keeps push acknowledgements strictly separate from pullCursor (lastPulledSeq).
 * - Durable idempotency keys + optimistic concurrency (expectedRevision) with explicit conflict queue.
 * - Paginated pull loop over consistent cross-collection sync_events cursor.
 */
(function (root) {
  'use strict';

  const Domain =
    typeof module !== 'undefined' && module.exports
      ? require('../domain/schema.js')
      : root.NurtureV44 && root.NurtureV44.Domain;

  const META_KEY_PREFIX = 'sync_engine_v45';

  function createIncrementalSyncEngine(options) {
    const opts = options || {};
    const persistence = opts.persistence || null;
    const namespace = opts.namespace ? String(opts.namespace) : 'default';
    const metaKey = namespace === 'default' ? META_KEY_PREFIX : `${META_KEY_PREFIX}:${namespace}`;
    let status = opts.initialStatus || 'local-only';
    let pullCursor = Number(opts.pullCursor || opts.lastPulledRevision || 0);
    let lastPushedSeq = 0;
    let flushing = false;

    const outbox = [];
    const conflicts = [];
    const seenIdempotencyKeys = new Set();
    const records = new Map(); // `${collection}:${recordId}` -> { collection, recordId, revision, deletedAt, payload }
    const listeners = new Set();

    function emitChange() {
      const snap = getSnapshot();
      for (const fn of listeners) {
        try { fn(snap); } catch {}
      }
    }

    function subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }

    function recordKey(collection, recordId) {
      return `${collection}:${recordId}`;
    }

    async function persistState() {
      if (!persistence || typeof persistence.writeMeta !== 'function') return;
      await persistence.writeMeta(metaKey, {
        namespace,
        pullCursor,
        lastPushedSeq,
        outbox: Domain.deepClone(outbox),
        conflicts: Domain.deepClone(conflicts),
        seenIdempotencyKeys: [...seenIdempotencyKeys],
        records: [...records.entries()],
      });
    }

    async function hydrate() {
      if (!persistence || typeof persistence.readMeta !== 'function') return getSnapshot();
      const saved = await persistence.readMeta(metaKey);
      if (!saved) return getSnapshot();
      pullCursor = Number(saved.pullCursor || 0);
      lastPushedSeq = Number(saved.lastPushedSeq || 0);
      outbox.length = 0;
      (saved.outbox || []).forEach((op) => outbox.push(op));
      conflicts.length = 0;
      (saved.conflicts || []).forEach((c) => conflicts.push(c));
      seenIdempotencyKeys.clear();
      (saved.seenIdempotencyKeys || []).forEach((k) => seenIdempotencyKeys.add(k));
      records.clear();
      (saved.records || []).forEach(([k, v]) => records.set(k, v));
      emitChange();
      return getSnapshot();
    }

    function enqueue(opInput) {
      const existing = records.get(recordKey(opInput.collection, opInput.recordId));
      const expectedRevision =
        opInput.expectedRevision !== undefined
          ? Number(opInput.expectedRevision)
          : existing
            ? Number(existing.revision || 0)
            : 0;

      const op = {
        ...Domain.createSyncOp(opInput),
        expectedRevision,
      };

      if (seenIdempotencyKeys.has(op.idempotencyKey)) {
        return { enqueued: false, duplicate: true, op };
      }
      seenIdempotencyKeys.add(op.idempotencyKey);
      outbox.push(op);
      // Fire-and-forget persistence for sync callers; durable callers should use enqueueAndPersist()
      if (persistence) {
        Promise.resolve(persistState()).catch(() => {});
      }
      emitChange();
      return { enqueued: true, duplicate: false, op };
    }

    /**
     * Durable enqueue: awaits persistence before confirming success.
     * Rolls back in-memory outbox entry if persistence throws.
     */
    async function enqueueAndPersist(opInput) {
      const existing = records.get(recordKey(opInput.collection, opInput.recordId));
      const expectedRevision =
        opInput.expectedRevision !== undefined
          ? Number(opInput.expectedRevision)
          : existing
            ? Number(existing.revision || 0)
            : 0;

      const op = {
        ...Domain.createSyncOp(opInput),
        expectedRevision,
      };

      if (seenIdempotencyKeys.has(op.idempotencyKey)) {
        return { enqueued: false, duplicate: true, op };
      }

      seenIdempotencyKeys.add(op.idempotencyKey);
      outbox.push(op);
      try {
        await persistState();
      } catch (err) {
        // Roll back in-memory state if durable persistence failed
        seenIdempotencyKeys.delete(op.idempotencyKey);
        const idx = outbox.findIndex((item) => item.idempotencyKey === op.idempotencyKey);
        if (idx >= 0) outbox.splice(idx, 1);
        throw err;
      }
      emitChange();
      return { enqueued: true, duplicate: false, op };
    }

    /**
     * Atomic durable local record update + outbox enqueue in a SINGLE persistence transaction.
     * Ensures local UI state and outbox never drift, and rolls back both on storage failure.
     * Supports both upsert and soft-delete tombstones (action: 'delete').
     */
    async function mutateAndEnqueue(opInput) {
      const key = recordKey(opInput.collection, opInput.recordId);
      const prevRecord = records.has(key) ? Domain.deepClone(records.get(key)) : undefined;
      const expectedRevision =
        opInput.expectedRevision !== undefined
          ? Number(opInput.expectedRevision)
          : prevRecord
            ? Number(prevRecord.revision || 0)
            : 0;

      const op = {
        ...Domain.createSyncOp(opInput),
        expectedRevision,
      };

      if (seenIdempotencyKeys.has(op.idempotencyKey)) {
        return { enqueued: false, duplicate: true, op };
      }

      const nextRecord = {
        collection: op.collection,
        recordId: op.recordId,
        revision: prevRecord ? Number(prevRecord.revision || 0) : 0,
        deletedAt: op.action === 'delete' ? op.deletedAt : null,
        payload: op.action === 'delete' ? null : Domain.deepClone(op.payload || {}),
      };

      records.set(key, nextRecord);
      seenIdempotencyKeys.add(op.idempotencyKey);
      outbox.push(op);

      try {
        await persistState();
      } catch (err) {
        // Atomic rollback of BOTH local record and outbox on persistence failure
        if (prevRecord === undefined) records.delete(key);
        else records.set(key, prevRecord);
        seenIdempotencyKeys.delete(op.idempotencyKey);
        const idx = outbox.findIndex((item) => item.idempotencyKey === op.idempotencyKey);
        if (idx >= 0) outbox.splice(idx, 1);
        throw err;
      }

      emitChange();
      return { enqueued: true, duplicate: false, op, record: Domain.deepClone(nextRecord) };
    }

    /**
     * Flushes a snapshot of pending outbox ops.
     * - Preserves any new ops enqueued while flushOutbox is in-flight.
     * - Removes ONLY ops explicitly acknowledged by transport (`ok: true` or `idempotent_replay: true`).
     * - Moves `conflict: true` responses to `conflicts` queue without silently overwriting.
     * - NEVER advances `pullCursor` (kept strictly separate from push acks).
     */
    async function flushOutbox(pushTransport) {
      if (typeof pushTransport !== 'function') {
        throw new Error('A pushTransport function is required to flush outbox.');
      }
      if (flushing) {
        return { pushed: 0, acknowledged: 0, conflicts: 0, remaining: outbox.length, skippedBusy: true };
      }
      if (!outbox.length) {
        return { pushed: 0, acknowledged: 0, conflicts: 0, remaining: 0 };
      }

      flushing = true;
      status = 'syncing';
      // Preserve legacy device-wipe entries for recovery, but never transmit them.
      const batch = Domain.deepClone(outbox.filter((op) =>
        op.action !== 'delete' || !op.idempotencyKey.startsWith('wipe-')
      ));
      let acknowledged = 0;
      let conflictCount = 0;

      try {
        const ackedKeys = new Set();
        const conflictedKeys = new Set();

        for (const op of batch) {
          const ack = await pushTransport(op);
          if (!ack) continue;

          if (ack.conflict === true) {
            conflictedKeys.add(op.idempotencyKey);
            conflictCount++;
            conflicts.push({
              op,
              reason: ack.reason || 'revision_mismatch',
              serverRevision: ack.server_revision ?? ack.serverRevision ?? null,
              serverRecord: ack.server_record ?? ack.serverRecord ?? null,
              detectedAt: new Date().toISOString(),
            });
            continue;
          }

          if (ack.ok === true || ack.idempotent_replay === true) {
            ackedKeys.add(op.idempotencyKey);
            acknowledged++;
            if (typeof ack.seq === 'number' && ack.seq > lastPushedSeq) {
              lastPushedSeq = ack.seq;
            }
            // Update local record revision from explicit ack without touching pullCursor
            const key = recordKey(op.collection, op.recordId);
            const nextRev = Number(ack.revision ?? ack.record?.revision ?? op.expectedRevision + 1);
            const existing = records.get(key);
            if (!existing || nextRev >= existing.revision) {
              records.set(key, {
                collection: op.collection,
                recordId: op.recordId,
                revision: nextRev,
                deletedAt: ack.deleted_at ?? op.deletedAt ?? null,
                payload: (ack.deleted_at ?? op.deletedAt) ? null : Domain.deepClone(ack.record || op.payload || {}),
              });
            }
          }
        }

        // Remove ONLY explicitly acknowledged or conflicted ops; preserve in-flight newly enqueued ops!
        for (let i = outbox.length - 1; i >= 0; i--) {
          const k = outbox[i].idempotencyKey;
          if (ackedKeys.has(k) || conflictedKeys.has(k)) {
            outbox.splice(i, 1);
          }
        }

        status = outbox.length === 0 ? (opts.simulated ? 'synced-simulated' : 'synced') : 'partial';
        await persistState();
        emitChange();
        return {
          pushed: batch.length,
          acknowledged,
          conflicts: conflictCount,
          remaining: outbox.length,
          lastPushedSeq,
          pullCursor,
        };
      } catch (err) {
        status = 'offline';
        await persistState();
        emitChange();
        throw err;
      } finally {
        flushing = false;
      }
    }

    function applyRemoteEvents(events, nextCursor) {
      let applied = 0;
      let tombstoned = 0;
      let skippedStale = 0;

      for (const ev of events || []) {
        const collection = ev.collection;
        const recordId = ev.record_id || ev.recordId;
        const nextRev = Number(ev.record_revision ?? ev.revision ?? 0);
        const deletedAt = ev.deleted_at ?? ev.deletedAt ?? null;
        const key = recordKey(collection, recordId);
        const existing = records.get(key);

        if (existing && existing.revision >= nextRev) {
          skippedStale++;
        } else {
          records.set(key, {
            collection,
            recordId,
            revision: nextRev,
            deletedAt,
            payload: deletedAt ? null : Domain.deepClone(ev.payload || {}),
          });
          applied++;
          if (deletedAt) tombstoned++;
        }

        const seq = Number(ev.seq ?? 0);
        if (seq > pullCursor) pullCursor = seq;
      }

      if (typeof nextCursor === 'number' && nextCursor > pullCursor) {
        pullCursor = nextCursor;
      }

      return { applied, tombstoned, skippedStale, pullCursor };
    }

    // Backwards-compatible helper for V4.4 callers
    function applyRemoteBatch(batch) {
      if (!batch || !Array.isArray(batch.changes || batch.events)) {
        throw new Error('Remote batch must include a changes or events array.');
      }
      const res = applyRemoteEvents(batch.events || batch.changes, batch.next_cursor ?? batch.latestRevision);
      return { ...res, lastPulledRevision: res.pullCursor };
    }

    /**
     * Paginated pull loop using consistent cross-collection cursor (sync_events.seq).
     */
    async function pullAll(pullTransport, pageSize) {
      if (typeof pullTransport !== 'function') {
        throw new Error('A pullTransport function is required.');
      }
      const limit = pageSize || 200;
      let totalApplied = 0;
      let totalTombstoned = 0;
      let pages = 0;
      let hasMore = true;

      status = 'syncing';
      try {
        while (hasMore) {
          const page = await pullTransport(pullCursor, limit);
          const events = page?.events || [];
          const next = Number(page?.next_cursor ?? pullCursor);
          const res = applyRemoteEvents(events, next);
          totalApplied += res.applied;
          totalTombstoned += res.tombstoned;
          pages++;
          hasMore = Boolean(page?.has_more) && events.length > 0;
          await persistState();
        }
        status = opts.simulated ? 'synced-simulated' : 'synced';
        emitChange();
        return { pages, applied: totalApplied, tombstoned: totalTombstoned, pullCursor };
      } catch (err) {
        status = 'offline';
        await persistState();
        emitChange();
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

    function getConflicts() {
      return Domain.deepClone(conflicts);
    }

    async function resolveConflict(index, strategy) {
      if (index < 0 || index >= conflicts.length) return;
      const item = conflicts[index];
      if (strategy === 'accept-server' && item.serverRecord) {
        const key = recordKey(item.op.collection, item.op.recordId);
        records.set(key, {
          collection: item.op.collection,
          recordId: item.op.recordId,
          revision: Number(item.serverRevision || 0),
          deletedAt: item.serverRecord.deleted_at || null,
          payload: Domain.deepClone(item.serverRecord),
        });
      }
      conflicts.splice(index, 1);
      await persistState();
      emitChange();
    }

    async function clearLocalRecords() {
      records.clear();
      pullCursor = 0;
      await persistState();
      emitChange();
    }

    async function purgeNamespaceCache() {
      outbox.length = 0;
      conflicts.length = 0;
      seenIdempotencyKeys.clear();
      records.clear();
      pullCursor = 0;
      lastPushedSeq = 0;
      status = 'revoked';
      await persistState();
      emitChange();
    }

    /** Records with a local change not yet acknowledged by the server. Quarantined legacy device wipes are excluded. */
    function getPendingRecordKeys() {
      return [...new Set(outbox
        .filter((op) => op.action !== 'delete' || !String(op.idempotencyKey).startsWith('wipe-'))
        .map((op) => recordKey(op.collection, op.recordId)))];
    }

    function getSnapshot() {
      return {
        namespace,
        status,
        pullCursor,
        lastPulledRevision: pullCursor,
        lastPushedSeq,
        pendingOutboxCount: outbox.length,
        conflictCount: conflicts.length,
        activeRecordCount: getActiveRecords().length,
        tombstoneCount: getTombstones().length,
      };
    }

    return {
      namespace,
      hydrate,
      persist: persistState,
      purgeNamespaceCache,
      clearLocalRecords,
      subscribe,
      enqueue,
      enqueueAndPersist,
      mutateAndEnqueue,
      flushOutbox,
      pullAll,
      applyRemoteEvents,
      applyRemoteBatch,
      getActiveRecords,
      getTombstones,
      getConflicts,
      resolveConflict,
      getSnapshot,
      getPendingRecordKeys,
      setStatus(next) {
        status = next;
        emitChange();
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
