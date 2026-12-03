const STORAGE_KEY = 'zukimanga-library-v1';
const DB_NAME = 'zukimanga-files';
let connection;

function read() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return {
      saved: saved.saved && typeof saved.saved === 'object' ? saved.saved : {},
      progress: saved.progress && typeof saved.progress === 'object' ? saved.progress : {},
      mode: saved.mode === 'scroll' ? 'scroll' : 'page',
      direction: saved.direction === 'rtl' ? 'rtl' : 'ltr',
    };
  } catch {
    return { saved: {}, progress: {}, mode: 'page', direction: 'ltr' };
  }
}

export const library = read();
export const entrySaved = key => Object.hasOwn(library.saved, key);

export function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(library));
    return true;
  } catch {
    return false;
  }
}

export function saveItem(item) {
  if (entrySaved(item.key)) delete library.saved[item.key];
  else library.saved[item.key] = item;
  return persist();
}

export function rememberPage(item, index, count) {
  const { key, id, type, provider, title, cover, year, seriesKey, feedPage, chapterLanguage, feedLanguage } = item;
  library.progress[key] = { item: { key, id, type, provider, title, cover, year, seriesKey, feedPage, chapterLanguage, feedLanguage }, index, count, time: Date.now() };
  const oldest = Object.entries(library.progress).sort(([, a], [, b]) => b.time - a.time).slice(150);
  for (const [key] of oldest) delete library.progress[key];
  persist();
}

function database() {
  if (!connection) {
    connection = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 2);
      request.onupgradeneeded = () => {
        const store = request.result.objectStoreNames.contains('books')
          ? request.transaction.objectStore('books')
          : request.result.createObjectStore('books', { keyPath: 'id' });
        store.createIndex('seriesKey', 'item.seriesKey');
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); connection = null; };
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Close other ZukiManga tabs and try again.'));
    }).catch(error => { connection = null; throw error; });
  }
  return connection;
}

async function operate(mode, action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('books', mode);
    const request = action(tx.objectStore('books'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error || request.error);
    tx.onabort = () => reject(tx.error || new Error('The file operation was interrupted.'));
  });
}

export const localBooks = () => operate('readonly', store => store.getAll()).then(books => books.map(book => book.item));
export const booksForSeries = key => operate('readonly', store => store.index('seriesKey').getAll(key)).then(books => books.map(book => book.item));
export const openBook = id => operate('readonly', store => store.get(id));

export async function addBook(title, pages, series) {
  const id = crypto.randomUUID();
  const item = { key: 'local:' + id, id, provider: 'local', type: 'comics', title, count: pages.length, year: '' };
  if (series) Object.assign(item, { seriesKey: series.key, type: series.type, cover: series.cover });
  await operate('readwrite', store => store.add({ id, item, pages }));
  return item;
}

export async function removeBook(id) {
  await operate('readwrite', store => store.delete(id));
  delete library.progress['local:' + id];
  persist();
}
