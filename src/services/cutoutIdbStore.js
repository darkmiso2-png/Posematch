const IDB_NAME = "pozy-cutout-cache-v1";
const IDB_STORE = "cutouts";

/**
 * @typedef {{ key: string, poseId: string, blob: Blob, updatedAt: number }} CutoutIdbRecord
 */

/**
 * Изолированное IndexedDB-хранилище Blob вырезок с LRU-лимитом и тихим fallback при отказе IDB.
 * @param {IDBFactory | null} idbFactory
 * @param {number} maxEntries
 */
export function createCutoutIdbStore(idbFactory, maxEntries) {
  let disabled = !idbFactory;
  /** @type {Promise<IDBDatabase | null> | null} */
  let dbPromise = null;

  /** @returns {Promise<IDBDatabase | null>} */
  function openDb() {
    if (disabled || !idbFactory) return Promise.resolve(null);
    if (!dbPromise) {
      dbPromise = new Promise((resolve) => {
        try {
          const req = idbFactory.open(IDB_NAME, 1);
          req.onupgradeneeded = () => {
            if (!req.result.objectStoreNames.contains(IDB_STORE)) {
              req.result.createObjectStore(IDB_STORE, { keyPath: "key" });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => {
            disabled = true;
            resolve(null);
          };
        } catch {
          disabled = true;
          resolve(null);
        }
      });
    }
    return dbPromise;
  }

  /** @param {string} key @returns {Promise<Blob | null>} */
  async function readBlob(key) {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const req = db.transaction(IDB_STORE, "readonly").objectStore(IDB_STORE).get(key);
        req.onsuccess = () => resolve(req.result?.blob instanceof Blob ? req.result.blob : null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  /** @param {(store: IDBObjectStore) => void} mutate */
  async function writeTx(mutate) {
    const db = await openDb();
    if (!db) return;
    await new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        mutate(tx.objectStore(IDB_STORE));
        tx.oncomplete = () => resolve(undefined);
        tx.onerror = () => resolve(undefined);
      } catch {
        resolve(undefined);
      }
    });
  }

  /** @param {CutoutIdbRecord} record */
  const writeRecord = (record) =>
    writeTx((store) => {
      store.put(record);
      store.getAll().onsuccess = (ev) => {
        const items = /** @type {CutoutIdbRecord[]} */ (
          /** @type {IDBRequest} */ (ev.target)?.result || []
        );
        if (items.length <= maxEntries) return;
        items.sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
        for (let i = 0; i < items.length - maxEntries; i++) store.delete(items[i].key);
      };
    });

  /** @param {string} poseId */
  const deleteByPoseId = (poseId) =>
    writeTx((store) => {
      store.getAll().onsuccess = (ev) => {
        const items = /** @type {CutoutIdbRecord[]} */ (
          /** @type {IDBRequest} */ (ev.target)?.result || []
        );
        for (const item of items) if (item.poseId === poseId) store.delete(item.key);
      };
    });

  return { readBlob, writeRecord, deleteByPoseId };
}
