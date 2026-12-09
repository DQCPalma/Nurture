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
    };
  }

  const api = {
    createMemoryAdapter,
    createLegacyLocalStorageAdapter,
    createIndexedDBAdapter,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.NurtureV44 = root.NurtureV44 || {};
    root.NurtureV44.Persistence = api;
  }
})(typeof window === 'undefined' ? globalThis : window);
