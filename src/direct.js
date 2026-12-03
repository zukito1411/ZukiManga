const config = new URL('../data/reader-config.json', import.meta.url);
const api = await fetch(config).then(async response => {
  const value = (await response.json()).api;
  if (!value) return '';
  const url = new URL(value);
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  return url.protocol === 'https:' || (local && url.protocol === 'http:') ? url.origin : '';
}).catch(() => '');

export const directEnabled = Boolean(api);
export const chapterKey = id => 'dex-chapter:' + id;
export const chapterImage = (id, index) => api + '/api/chapter/' + encodeURIComponent(id) + '/page/' + index;
const calls = new Map();

async function get(path) {
  if (!directEnabled) return null;
  const now = Date.now();
  const existing = calls.get(path);
  if (existing && existing.until > now) return existing.promise;
  if (calls.size >= 150) calls.delete(calls.keys().next().value);
  const promise = fetch(api + '/api/' + path, { signal: AbortSignal.timeout(13000) })
    .then(response => {
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Could not load chapters.');
      return response.json();
    }).catch(error => { calls.delete(path); throw error; });
  calls.set(path, { promise, until: now + 90_000 });
  return promise;
}

export const dexItem = id => get('series/' + encodeURIComponent(id));
export const dexChapter = id => get('chapter/' + encodeURIComponent(id));
export function dexChapters(id, page = 1, language) {
  const query = new URLSearchParams({ page, lang: language || 'auto' });
  return get('series/' + encodeURIComponent(id) + '/chapters?' + query);
}

export function dexCatalog({ type, query, page = 1, size = 15, sort = 'popular' }) {
  const params = new URLSearchParams({ page, limit: size, sort, languages: 'all' });
  if (query) params.set('q', query);
  if (type) params.set('type', type);
  return get('catalog?' + params);
}

function titleKey(title) {
  return String(title).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function titleKeys(item) {
  return new Set([item.title, ...(item.aliases ?? [])].map(titleKey).filter(Boolean));
}

export function exactDexMatch(item, options) {
  const titles = titleKeys(item);
  const matches = options.filter(candidate => candidate.type === item.type &&
    [...titleKeys(candidate)].some(title => titles.has(title)));
  if (matches.length < 2) return matches[0];
  const sameYear = matches.filter(candidate => item.year && candidate.year === item.year);
  return sameYear.length === 1 ? sameYear[0] : undefined;
}

export async function findDexItem(item, bundled) {
  if (item.provider === 'dex') return item;
  if (!directEnabled || item.provider !== 'kitsu') return null;
  const match = exactDexMatch(item, bundled);
  if (match) return match;
  const titles = [...new Set([item.title, ...(item.aliases ?? [])].filter(Boolean))].slice(0, 4);
  for (const query of titles) {
    const result = await dexCatalog({ type: item.type, query, size: 20 });
    const found = exactDexMatch(item, result?.items ?? []);
    if (found) return found;
  }
  return null;
}
