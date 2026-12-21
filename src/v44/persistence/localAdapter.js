/* Nurture V4.4 — Local Persistence Boundary
 * IndexedDB-ready interface with non-destructive legacy localStorage adapter.
 * Preserves legacy storage key ('francisco-care-v1') for compatibility.
 */
(function (root) {
  'use strict';

  const Domain =
    typeof module !== 'undefined' && module.exports
      ? require('../domain/schema.js')
      : root.NurtureV44 && root.NurtureV44.Domain;

  function createMemoryAdapter(initialData) {
    const store = new Map();
    if (initialData) store.set('state', Domain.deepClone(initialData));
    return {
      kind: 'memory',
      async readState() {
        return store.has('state') ? Domain.deepClone(store.get('state')) : null;
      },
      async writeState(nextState) {
        store.set('state', Domain.deepClone(nextState));
      },
      async readMeta(key) {
        return store.has('meta:' + key) ? Domain.deepClone(store.get('meta:' + key)) : null;
      },
      async writeMeta(key, value) {
        store.set('meta:' + key, Domain.deepClone(value));
      },
      async listKeys() {
        return [...store.keys()];
      },
      async readRaw(fullKey) {
        return store.has(fullKey) ? Domain.deepClone(store.get(fullKey)) : null;
      },
      async writeRaw(fullKey, value) {
        store.set(fullKey, Domain.deepClone(value));
      },
      async deleteRaw(fullKey) {
        store.delete(fullKey);
      },
    };
  }

  function createLegacyLocalStorageAdapter(storageKey) {
    const key = storageKey || Domain.LEGACY_STORAGE_KEY;
    const metaPrefix = key + ':v44meta:';
    return {
      kind: 'legacy-localstorage',
      storageKey: key,
      async readState() {
        if (typeof localStorage === 'undefined') return null;
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      },
      async writeState(nextState) {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem(key, JSON.stringify(nextState));
      },
      async readMeta(name) {
        if (typeof localStorage === 'undefined') return null;
        const raw = localStorage.getItem(metaPrefix + name);
        return raw ? JSON.parse(raw) : null;
      },
      async writeMeta(name, value) {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem(metaPrefix + name, JSON.stringify(value));
      },
    };
  }

  function createIndexedDBAdapter(dbName) {
    const name = dbName || 'nurture-v44-local';
    function openDb() {
      return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
          reject(new Error('IndexedDB unavailable in this environment'));
          return;
        }
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    async function tx(mode, fn) {
      const db = await openDb();
      return new Promise((resolve, reject) => {
        const t = db.transaction('kv', mode);
        const s = t.objectStore('kv');
        const req = fn(s);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
      });
    }
    return {
      kind: 'indexeddb',
      dbName: name,
      async readState() {
        const val = await tx('readonly', (s) => s.get('state'));
        return val ? Domain.deepClone(val) : null;
      },
      async writeState(nextState) {
        await tx('readwrite', (s) => s.put(Domain.deepClone(nextState), 'state'));
      },
      async readMeta(key) {
        const val = await tx('readonly', (s) => s.get('meta:' + key));
        return val ? Domain.deepClone(val) : null;
      },
      async writeMeta(key, value) {
        await tx('readwrite', (s) => s.put(Domain.deepClone(value), 'meta:' + key));
      },
      async listKeys() {
        const keys = await tx('readonly', (s) => s.getAllKeys());
        return Array.isArray(keys) ? keys.map(String) : [];
      },
      async readRaw(fullKey) {
        const val = await tx('readonly', (s) => s.get(fullKey));
        return val !== undefined ? Domain.deepClone(val) : null;
      },
      async writeRaw(fullKey, value) {
        await tx('readwrite', (s) => s.put(Domain.deepClone(value), fullKey));
      },
      async deleteRaw(fullKey) {
        await tx('readwrite', (s) => s.delete(fullKey));
      },
    };
  }

  /**
   * Idempotent, recoverable migration from a legacy persistence store into a target store.
   * - Preserves accounts, family namespaces, pending outbox ops, conflicts, pull cursors, sleep timers, and records.
   * - Never overwrites an existing non-empty key in target (no silent empty-state overwrite).
   * - Records an idempotent receipt so repeated runs are safe no-ops.
   */
  async function migratePersistenceStore(sourceAdapter, targetAdapter, migrationId) {
    const id = String(migrationId || 'legacy-to-universal');
    const receiptKey = `migration_receipt:${id}`;
    const existingReceipt = await targetAdapter.readMeta(receiptKey);
    if (existingReceipt && existingReceipt.completed) {
      return { migrated: false, alreadyCompleted: true, copiedKeys: 0, skippedKeys: 0 };
    }

    const keys = typeof sourceAdapter.listKeys === 'function' ? await sourceAdapter.listKeys() : [];
    let copiedKeys = 0;
    let skippedKeys = 0;

    for (const fullKey of keys) {
      if (fullKey.startsWith('meta:migration_receipt:')) continue;
      const existingTarget = await targetAdapter.readRaw(fullKey);
      if (existingTarget !== null && existingTarget !== undefined) {
        skippedKeys++;
        continue;
      }
      const val = await sourceAdapter.readRaw(fullKey);
      if (val === null || val === undefined) continue;
      await targetAdapter.writeRaw(fullKey, val);
      copiedKeys++;
    }

    await targetAdapter.writeMeta(receiptKey, {
      completed: true,
      migrationId: id,
      copiedKeys,
      skippedKeys,
      migratedAt: new Date().toISOString(),
    });

    return { migrated: true, alreadyCompleted: false, copiedKeys, skippedKeys };
  }

  /**
   * Canonical V4.7 IndexedDB adapter that automatically and idempotently migrates
   * V4.5 ('nurture-v45-local') and V4.6 ('nurture-v46-local') databases on first access.
   */
  function createUnifiedIndexedDBAdapter(canonicalName, legacyNames) {
    const target = createIndexedDBAdapter(canonicalName || 'nurture-universal-local');
    const legacyList = Array.isArray(legacyNames) ? legacyNames : ['nurture-v45-local', 'nurture-v46-local'];
    let migrationPromise = null;

    async function ensureMigrated() {
      if (!migrationPromise) {
        migrationPromise = (async () => {
          for (const oldName of legacyList) {
            if (!oldName || oldName === target.dbName) continue;
            try {
              const oldAdapter = createIndexedDBAdapter(oldName);
              await migratePersistenceStore(oldAdapter, target, `${oldName}->${target.dbName}`);
            } catch {
              // Non-fatal if legacy DB does not exist or browser blocks probing
            }
          }
        })();
      }
      await migrationPromise;
    }

    return {
      kind: 'indexeddb-unified',
      dbName: target.dbName,
      ensureMigrated,
      async readState() { await ensureMigrated(); return target.readState(); },
      async writeState(nextState) { await ensureMigrated(); return target.writeState(nextState); },
      async readMeta(key) { await ensureMigrated(); return target.readMeta(key); },
      async writeMeta(key, value) { await ensureMigrated(); return target.writeMeta(key, value); },
      async listKeys() { await ensureMigrated(); return target.listKeys(); },
      async readRaw(fullKey) { await ensureMigrated(); return target.readRaw(fullKey); },
      async writeRaw(fullKey, value) { await ensureMigrated(); return target.writeRaw(fullKey, value); },
      async deleteRaw(fullKey) { await ensureMigrated(); return target.deleteRaw(fullKey); },
    };
  }

  const api = {
    createMemoryAdapter,
    createLegacyLocalStorageAdapter,
    createIndexedDBAdapter,
    migratePersistenceStore,
    createUnifiedIndexedDBAdapter,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.Persistence = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
