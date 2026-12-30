const IDB_NAME = "pozy-cutout-cache-v1";
const IDB_STORE = "cutouts";
const DEFAULT_OP_TIMEOUT_MS = 5000;

/**
 * @typedef {{ key: string, poseId: string, blob: Blob, updatedAt: number }} CutoutIdbRecord
 * @typedef {{ opTimeoutMs?: number }} CutoutIdbOptions
 */

/**
 * Изолированное IndexedDB-хранилище Blob вырезок с LRU-лимитом, защитой от зависаний
 * (`onblocked`/`onversionchange`/`onclose`/`onabort`) и тихим fallback при отказе IDB.
 * @param {IDBFactory | null} idbFactory
 * @param {number} maxEntries
 * @param {CutoutIdbOptions} [options]
 */
export function createCutoutIdbStore(idbFactory, maxEntries, options = {}) {
  const opTimeoutMs =
    typeof options.opTimeoutMs === "number" && options.opTimeoutMs >= 0
      ? options.opTimeoutMs
      : DEFAULT_OP_TIMEOUT_MS;
  let disabled = !idbFactory;
  /** @type {Promise<IDBDatabase | null> | null} */
  let dbPromise = null;

  /** @returns {Promise<IDBDatabase | null>} */
  function openDb() {
    if (disabled || !idbFactory) return Promise.resolve(null);
    if (dbPromise) return dbPromise;

    let shouldCache = true;
    /** @type {Promise<IDBDatabase | null>} */
    const currentOpen = new Promise((resolve) => {
      let settled = false;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timer = null;

      const clearIfOwned = () => {
        shouldCache = false;
        if (dbPromise === currentOpen) dbPromise = null;
      };

      /** @param {IDBDatabase | null} value */
      const settle = (value) => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        resolve(value);
      };

      if (opTimeoutMs > 0) {
        timer = setTimeout(() => {
          clearIfOwned();
          settle(null);
        }, opTimeoutMs);
      }

      try {
        const req = idbFactory.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(IDB_STORE)) {
            req.result.createObjectStore(IDB_STORE, { keyPath: "key" });
          }
        };
        req.onblocked = () => {
          if (settled) return;
          clearIfOwned();
          settle(null);
        };
        req.onsuccess = () => {
          const db = req.result;
          if (settled) {
            try {
              db.close();
            } catch {
              /* ignore late db close error */
            }
            return;
          }
          db.onversionchange = () => {
            clearIfOwned();
            try {
              db.close();
            } catch {
              /* ignore close error on versionchange */
            }
          };
          db.onclose = () => {
            clearIfOwned();
          };
          settle(db);
        };
        req.onerror = () => {
          if (settled) return;
          disabled = true;
          clearIfOwned();
          settle(null);
        };
      } catch {
        disabled = true;
        clearIfOwned();
        settle(null);
      }
    });

    if (shouldCache) dbPromise = currentOpen;
    return currentOpen;
  }

  /** @param {string} key @returns {Promise<Blob | null>} */
  async function readBlob(key) {
    const openPromise = openDb();
    const db = await openPromise;
    if (!db) return null;
    return new Promise((resolve) => {
      let settled = false;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timer = null;

      /** @param {Blob | null} value */
      const settle = (value) => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        resolve(value);
      };

      if (opTimeoutMs > 0) {
        timer = setTimeout(() => settle(null), opTimeoutMs);
      }

      try {
        const tx = db.transaction(IDB_STORE, "readonly");
        tx.onabort = () => settle(null);
        tx.onerror = () => settle(null);
        const req = tx.objectStore(IDB_STORE).get(key);
        req.onsuccess = () => settle(req.result?.blob instanceof Blob ? req.result.blob : null);
        req.onerror = () => settle(null);
      } catch {
        if (dbPromise === openPromise) dbPromise = null;
        settle(null);
      }
    });
  }

  /** @param {(store: IDBObjectStore) => void} mutate @returns {Promise<boolean>} */
  async function writeTx(mutate) {
    const openPromise = openDb();
    const db = await openPromise;
    if (!db) return !idbFactory;
    return new Promise((resolve) => {
      let settled = false;
      /** @type {ReturnType<typeof setTimeout> | null} */
      let timer = null;

      /** @param {boolean} ok */
      const settle = (ok) => {
        if (settled) return;
        settled = true;
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
        resolve(ok);
      };

      if (opTimeoutMs > 0) {
        timer = setTimeout(() => settle(false), opTimeoutMs);
      }

      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.oncomplete = () => settle(true);
        tx.onerror = () => settle(false);
        tx.onabort = () => settle(false);
        mutate(tx.objectStore(IDB_STORE));
      } catch {
        if (dbPromise === openPromise) dbPromise = null;
        settle(false);
      }
    });
  }

  /** @param {CutoutIdbRecord} record */
  const writeRecord = (record) =>
    writeTx((store) => {
      store.put(record);
      const req = store.getAll();
      req.onsuccess = (ev) => {
        try {
          const rawItems = /** @type {unknown} */ (/** @type {IDBRequest} */ (ev.target)?.result);
          if (!Array.isArray(rawItems) || rawItems.length <= maxEntries) return;
          const items = rawItems.filter(
            (item) => Boolean(item) && typeof item === "object" && typeof item.key === "string"
          );
          if (items.length <= maxEntries) return;
          items.sort((a, b) => (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0));
          for (let i = 0; i < items.length - maxEntries; i += 1) {
            store.delete(items[i].key);
          }
        } catch {
          /* ignore malformed IDB eviction records */
        }
      };
    });

  /** @param {string} poseId */
  const deleteByPoseId = (poseId) =>
    writeTx((store) => {
      const req = store.getAll();
      req.onsuccess = (ev) => {
        try {
          const rawItems = /** @type {unknown} */ (/** @type {IDBRequest} */ (ev.target)?.result);
          if (!Array.isArray(rawItems)) return;
          for (const item of rawItems) {
            if (
              item &&
              typeof item === "object" &&
              typeof item.key === "string" &&
              item.poseId === poseId
            ) {
              store.delete(item.key);
            }
          }
        } catch {
          /* ignore malformed IDB records on delete */
        }
      };
    });

  /** @param {{ throwOnError?: boolean }} [options] */
  const clearAll = async (options) => {
    const ok = await writeTx((store) => {
      store.clear();
    });
    if (options?.throwOnError && !ok) {
      throw new Error("Cutout IndexedDB clear failed");
    }
  };

  return { readBlob, writeRecord, deleteByPoseId, clearAll };
}
