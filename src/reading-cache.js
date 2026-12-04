// Separate from saved titles/imports. Only positive reading data is persisted here.
export function createReadingCache({ indexedDB = globalThis.indexedDB, now = Date.now, limit = 200, maxBytes = 16 * 1024 * 1024 } = {}) {
  let database;
  const open = () => database ??= new Promise(resolve => {
    if (!indexedDB) return resolve(null);
    try {
      const request = indexedDB.open('zukimanga-reading-cache', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('entries', { keyPath: 'key' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  async function transaction(mode, work) {
    try {
      const db = await open(); if (!db) return null;
      return await new Promise(resolve => {
        const tx = db.transaction('entries', mode), store = tx.objectStore('entries');
        let result;
        work(store, value => { result = value; });
        tx.oncomplete = () => resolve(result);
        tx.onerror = tx.onabort = () => resolve(null);
      });
    } catch { return null; }
  }
  const get = async key => {
    const entry = await transaction('readonly', (store, done) => { const req = store.get(key); req.onsuccess = () => done(req.result); });
    return entry?.until > now() ? entry.value : null;
  };
  async function set(key, value, ttl) {
    const bytes = JSON.stringify(value).length * 2;
    if (bytes > maxBytes / 2) return;
    await transaction('readwrite', store => {
      store.put({ key, value, bytes, at: now(), until: now() + ttl });
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = req.result.sort((a, b) => b.at - a.at); let count = 0, size = 0;
        for (const row of rows) {
          size += row.bytes; count++;
          if (row.until <= now() || count > limit || size > maxBytes) store.delete(row.key);
        }
      };
    });
  }
  const remove = key => transaction('readwrite', store => store.delete(key));
  return { get, set, remove };
}
