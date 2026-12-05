// Only positive reading data is persisted here, apart from saved titles and imports.
export function createReadingCache({ indexedDB = globalThis.indexedDB, now = Date.now, limit = 200, maxBytes = 16 * 1024 * 1024 } = {}) {
  let database;
  const open = () => database ??= new Promise(resolve => {
    if (!indexedDB) return resolve(null);
    try {
      const request = indexedDB.open('zukimanga-reading-cache', 2);
      request.onupgradeneeded = event => {
        const db = request.result;
        const metadata = db.createObjectStore('metadata', { keyPath: 'key' });
        if (!event.oldVersion) { db.createObjectStore('entries', { keyPath: 'key' }); return; }
        const oldEntries = request.transaction.objectStore('entries').openCursor();
        oldEntries.onsuccess = () => {
          const cursor = oldEntries.result;
          if (!cursor) return;
          const { key, bytes, at, until } = cursor.value;
          metadata.put({ key, bytes, at, until });
          cursor.continue();
        };
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  async function transaction(mode, work) {
    try {
      const db = await open(); if (!db) return null;
      return await new Promise(resolve => {
        const tx = db.transaction(mode === 'readwrite' ? ['entries', 'metadata'] : ['entries'], mode);
        let result;
        work(tx, value => { result = value; });
        tx.oncomplete = () => resolve(result);
        tx.onerror = tx.onabort = () => resolve(null);
      });
    } catch { return null; }
  }
  const get = async key => {
    const entry = await transaction('readonly', (tx, done) => {
      const request = tx.objectStore('entries').get(key);
      request.onsuccess = () => done(request.result);
    });
    return entry?.until > now() ? entry.value : null;
  };
  async function set(key, value, ttl) {
    const bytes = JSON.stringify(value).length * 2;
    if (bytes > maxBytes / 2) return;
    await transaction('readwrite', tx => {
      const entries = tx.objectStore('entries'), metadata = tx.objectStore('metadata');
      const at = now(), row = { key, bytes, at, until: at + ttl };
      entries.put({ ...row, value });
      metadata.put(row);
      // Prune using small records so each write does not clone every chapter index.
      const request = metadata.getAll();
      request.onsuccess = () => {
        const rows = request.result.sort((a, b) => b.at - a.at);
        let count = 0, size = 0;
        for (const row of rows) {
          if (row.until <= at || count >= limit || size + row.bytes > maxBytes) {
            entries.delete(row.key);
            metadata.delete(row.key);
          } else {
            count++;
            size += row.bytes;
          }
        }
      };
    });
  }
  const remove = key => transaction('readwrite', tx => {
    tx.objectStore('entries').delete(key);
    tx.objectStore('metadata').delete(key);
  });
  return { get, set, remove };
}
