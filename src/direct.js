import { chapterCoverage, loadEnglishChapters } from './chapters.js';
import { readerOrigin } from './reader-config.js';

const config = new URL('../data/reader-config.json', import.meta.url);
const onDevice = globalThis.ZukiMangaAndroid === true;
const deviceReader = onDevice ? (await import('./device-reader.js')).createDeviceReader() : null;
const api = onDevice ? new URL(import.meta.url).origin : await fetch(config).then(async response => {
  if (!response.ok) return '';
  return readerOrigin((await response.json()).api);
}).catch(() => '');

export const directEnabled = Boolean(api);
export const chapterKey = id => 'dex-chapter:' + id;
const deviceImages = new Map();
export const chapterImage = (id, index) => deviceImages.get(id)?.[index] ?? api + '/api/chapter/' + encodeURIComponent(id) + '/page/' + index;
const calls = new Map();

async function get(path) {
  if (!directEnabled) return null;
  const now = Date.now();
  const existing = calls.get(path);
  if (existing && existing.until > now) return existing.promise;
  if (calls.size >= 150) calls.delete(calls.keys().next().value);
  const url = api + '/api/' + path;
  const request = deviceReader ? deviceReader(new Request(url)) : fetch(url, { signal: AbortSignal.timeout(13000) });
  const promise = request
    .then(response => {
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Could not load chapters.');
      return response.json();
    }).catch(error => { calls.delete(path); throw error; });
  calls.set(path, { promise, until: now + 90_000 });
  return promise;
}

export const dexItem = id => get('series/' + encodeURIComponent(id));
export const dexChapter = async id => {
  const chapter = await get('chapter/' + encodeURIComponent(id));
  if (onDevice && chapter?.images) {
    if (deviceImages.size >= 30) deviceImages.delete(deviceImages.keys().next().value);
    deviceImages.set(id, chapter.images);
  }
  return chapter;
};
const chapterIndexes = new Map();
export function dexChapterIndex(id) {
  const now = Date.now();
  const entry = chapterIndexes.get(id);
  if (entry && entry.until > now) return entry.promise;
  if (chapterIndexes.size >= 50) chapterIndexes.delete(chapterIndexes.keys().next().value);
  const promise = loadEnglishChapters(page => {
    const query = new URLSearchParams({ page, lang: 'en' });
    return get('series/' + encodeURIComponent(id) + '/chapters?' + query);
  }).catch(error => { chapterIndexes.delete(id); throw error; });
  chapterIndexes.set(id, { promise, until: now + 90_000 });
  return promise;
}

export async function dexChapters(id, page = 1) {
  const chapters = await dexChapterIndex(id);
  page = Math.min(Math.max(1, page), Math.max(1, Math.ceil(chapters.length / 100)));
  const start = (page - 1) * 100;
  return { items: chapters.slice(start, start + 100), page, language: 'en',
    total: chapters.length, hasNext: start + 100 < chapters.length, indexComplete: true,
    coverage: chapterCoverage(chapters) };
}

export function dexCatalog({ type, query, page = 1, size = 15, sort = 'popular' }) {
  const params = new URLSearchParams({ page, limit: size, sort });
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
