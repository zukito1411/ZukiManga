import { dexCatalog, dexItem, exactDexMatch, findDexItem } from './direct.js';
import { automaticSources, extraSourcesEnabled, isExtraSource, sameEdition, sourceReader, webSources } from './sources.js';

export const formats = {
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  comics: 'Comics',
};

export const providers = {
  ...webSources,
  kitsu: { name: 'Kitsu', url: 'https://kitsu.app/' },
  dex: { name: 'MangaDex', url: 'https://mangadex.org/' },
  archive: { name: 'Internet Archive', url: 'https://archive.org/details/comics' },
  web: { name: 'Pepper&Carrot', url: 'https://www.peppercarrot.com/' },
  local: { name: 'On this device' },
};

export const archiveQuery = 'collection:comics AND mediatype:texts AND date:[1800 TO 1955] AND language:(eng OR en OR English) AND (licenseurl:*publicdomain* OR rights:"Public Domain")';
export const archiveFields = ['identifier', 'title', 'creator', 'description', 'date', 'language', 'licenseurl', 'rights'];

const KITSU = 'https://kitsu.io/api/edge/manga';
const ARCHIVE = 'https://archive.org';
const safeId = /^[\w.-]+$/;

function field(value) {
  return String(Array.isArray(value) ? (value[0] ?? '') : (value ?? '')).trim();
}

export function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

export function kitsuItem(entry) {
  const a = entry?.attributes;
  const id = String(entry?.id ?? '');
  if (!a || !/^\d+$/.test(id) || a.nsfw || a.ageRating === 'R18' || !Object.hasOwn(formats, a.subtype) || a.subtype === 'comics') return null;
  const title = field(a.titles?.en || a.titles?.en_us || a.canonicalTitle);
  if (!title) return null;
  return {
    key: 'kitsu:' + id,
    id,
    provider: 'kitsu',
    type: a.subtype,
    title,
    aliases: [...Object.values(a.titles ?? {}), ...(a.abbreviatedTitles ?? [])].filter(Boolean),
    cover: httpsUrl(a.posterImage?.medium ?? a.posterImage?.original),
    description: field(a.synopsis || a.description),
    year: field(a.startDate).slice(0, 4),
    count: Number.isInteger(a.chapterCount) && a.chapterCount > 0 ? a.chapterCount : null,
    status: field(a.status),
    url: 'https://kitsu.app/manga/' + encodeURIComponent(a.slug || id),
  };
}

export function archiveItem(entry) {
  const id = field(entry?.identifier);
  const title = field(entry?.title);
  const year = field(entry?.date).match(/^\d{4}/)?.[0] ?? '';
  const languages = Array.isArray(entry?.language) ? entry.language : [entry?.language];
  if (!safeId.test(id) || !title || !archiveLicense(entry) || Number(year) < 1800 || Number(year) > 1955 ||
      !languages.length || !languages.every(language => /^(?:eng|english|en(?:[-_][a-z]{2})?)$/i.test(language ?? ''))) return null;
  return {
    key: 'archive:' + id,
    id,
    provider: 'archive',
    type: 'comics',
    language: 'en',
    title,
    creator: field(entry.creator),
    description: field(entry.description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    year,
    cover: ARCHIVE + '/services/img/' + encodeURIComponent(id),
    url: ARCHIVE + '/details/' + encodeURIComponent(id),
  };
}

export function archiveLicense(entry) {
  const license = field(entry?.licenseurl);
  return /^https?:\/\/creativecommons\.org\/publicdomain\/(?:mark|zero)\//i.test(license) ||
    /\bpublic domain\b/i.test(field(entry?.rights)) && !/\b(?:not|except)\b/i.test(field(entry?.rights));
}

export function matchText(item, query) {
  const tokens = query.toLowerCase().trim().split(/\s+/);
  const haystack = [item.title, item.creator, ...(item.aliases ?? [])].join(' ').toLowerCase();
  return tokens.every(token => haystack.includes(token));
}

export function seriesSummary(value) {
  return String(value ?? '').split(/^[ \t]*(?:\*\*)?(?:external )?links:?(?:\*\*)?:?[ \t]*$/im)[0]
    .replace(/(?:\s*---\s*)$/, '').replace(/\[([^\]]+)\]\(https?:\/\/[^)\n]+\)/g, '$1').trim();
}

export function indexPage(items, { type, query = '', page = 1, size = 15, sort = 'popular' }) {
  let matches = items.filter(item => (!type || type === item.type) && matchText(item, query));
  if (sort === 'title') matches = matches.toSorted((a, b) => a.title.localeCompare(b.title));
  if (sort === 'recent') matches = matches.toSorted((a, b) => b.year.localeCompare(a.year));
  return { items: matches.slice((page - 1) * size, page * size), total: matches.length, hasNext: page * size < matches.length };
}

async function json(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Catalog request returned ' + response.status + '.');
  return response.json();
}

const calls = new Map();

function cached(url) {
  const now = Date.now();
  const entry = calls.get(url);
  if (entry && entry.expiry > now) return entry.promise;
  if (calls.size >= 100) calls.delete(calls.keys().next().value);
  const promise = json(url).catch(error => { calls.delete(url); throw error; });
  calls.set(url, { promise, expiry: now + 5 * 60 * 1000 });
  return promise;
}

const snapshot = () => cached(new URL('../data/catalog.json', import.meta.url).href);

export function mergeSeriesResults(primary, metadata) {
  return [...primary, ...metadata.filter(item => !exactDexMatch(item, primary))];
}

export async function searchSeries(options) {
  const sources = [...(extraSourcesEnabled ? automaticSources(options.type) : []), 'dex'];
  const responses = await Promise.allSettled([
    ...sources.map(provider => catalog({ ...options, provider })),
  ]);
  const results = responses.filter(row => row.status === 'fulfilled').map(row => row.value);
  if (!results.length) throw new Error('The title sources are temporarily unavailable.');
  const bySource = Object.fromEntries(responses.flatMap((row, i) => row.status === 'fulfilled' ? [[sources[i], row.value]] : []));
  return { items: mergeReadingResults(sources.flatMap(id => bySource[id]?.items ?? [])),
    total: results.reduce((total, row) => total + row.total, 0),
    hasNext: results.some(row => row.hasNext), cached: results.some(row => row.cached), estimated: results.some(row => row.estimated),
    sources: Object.keys(bySource), failedSources: sources.filter((_, i) => responses[i].status === 'rejected'), federated: true };
}

export function mergeReadingResults(items) {
  const merged = [];
  for (const item of items) {
    const matches = merged.filter(candidate => sameEdition(item, candidate));
    if (matches.length === 1) {
      const existing = matches[0];
      const alternatives = existing.alternativeSources ??= [];
      if (item.key !== existing.key && !alternatives.some(row => row.key === item.key)) alternatives.push(item);
    } else merged.push({ ...item, alternativeSources: [...(item.alternativeSources ?? [])] });
  }
  return merged;
}

export async function catalog({ provider, type, query = '', page = 1, size = 15, sort = 'popular' }) {
  if (provider === 'all' && extraSourcesEnabled) return searchSeries({ type, query, page, size, sort });
  if (isExtraSource(provider) && extraSourcesEnabled) return sourceReader.search(provider, { type, query, page, sort });
  if (provider === 'dex') {
    try {
      const result = await dexCatalog({ type, query, page, size, sort });
      if (result) return result;
    } catch { /* Show the bundled index during service outages. */ }
    const saved = indexPage((await snapshot()).dex, { type, query, page, size, sort });
    return { ...saved, items: saved.items.map(item => ({ ...item, chapterAvailability: 'unverified' })), cached: true };
  }
  if (provider !== 'kitsu' && provider !== 'archive') throw new Error('Unknown catalog source.');
  try {
    return provider === 'kitsu'
      ? await kitsuPage({ type, query, page, size, sort })
      : await archivePage({ query, page, size, sort });
  } catch {
    const offline = indexPage((await snapshot())[provider], { type, query, page, size, sort });
    return { ...offline, cached: true };
  }
}

async function kitsuPage({ type, query, page, size, sort }) {
  const params = new URLSearchParams({ 'page[limit]': size, 'page[offset]': (page - 1) * size });
  if (query) params.set('filter[text]', query);
  if (type) params.set('filter[subtype]', type);
  if (sort === 'recent') params.set('sort', '-startDate');
  if (sort === 'title') params.set('sort', 'canonicalTitle');
  if (!query && sort === 'popular') params.set('sort', 'popularityRank');
  const data = await cached(KITSU + '?' + params);
  const total = Number(data.meta?.count ?? 0);
  return { items: data.data.map(kitsuItem).filter(Boolean), total, hasNext: Boolean(data.links?.next) || page * size < total };
}

export function archiveSearchUrl({ query = '', page = 1, size = 15, sort = 'popular' } = {}) {
  const terms = query.match(/[\p{L}\p{N}]+/gu)?.join(' ');
  const filter = terms ? ' AND title:(' + terms.split(' ').map(term => '"' + term + '"').join(' AND ') + ')' : '';
  const params = new URLSearchParams({ q: archiveQuery + filter, rows: size, page, output: 'json' });
  for (const name of archiveFields) params.append('fl[]', name);
  params.set('sort[]', { popular: 'downloads desc', recent: 'date desc', title: 'titleSorter asc' }[sort] ?? 'downloads desc');
  return ARCHIVE + '/advancedsearch.php?' + params;
}

async function archivePage(options) {
  const { response } = await cached(archiveSearchUrl(options));
  return {
    items: response.docs.map(archiveItem).filter(Boolean),
    total: response.numFound,
    hasNext: options.page * options.size < response.numFound,
  };
}

export async function itemByKey(key) {
  const [provider, id] = String(key).split(':');
  if (!safeId.test(id ?? '')) return null;
  if (isExtraSource(provider) && extraSourcesEnabled) return sourceReader.item(provider, id);
  if (provider === 'dex') {
    try {
      const item = await dexItem(id);
      if (item) return item;
    } catch { /* Bookmarked metadata remains available offline. */ }
    return (await snapshot()).dex.find(item => item.key === key) ?? null;
  }
  try {
    if (provider === 'kitsu' && /^\d+$/.test(id)) return kitsuItem((await cached(KITSU + '/' + id)).data);
    if (provider === 'archive') {
      const data = await cached(ARCHIVE + '/metadata/' + encodeURIComponent(id));
      return data.metadata ? archiveItem(data.metadata) : null;
    }
  } catch {
    return (await snapshot())[provider]?.find(item => item.key === key) ?? null;
  }
  return null;
}

export async function readableSeries(item) {
  if (item.provider === 'dex') return item;
  if (item.provider !== 'kitsu' && !isExtraSource(item.provider)) return null;
  const match = await findDexItem({ ...item, provider: 'kitsu' }, (await snapshot()).dex);
  return match && sameEdition(item, match) ? match : null;
}

export async function archivePages(item) {
  const id = encodeURIComponent(item.id);
  const data = await cached(ARCHIVE + '/metadata/' + id);
  if (!data.metadata || !archiveItem({ ...data.metadata, identifier: item.id }) ||
      /^(?:true|1|yes)$/i.test(String(data.metadata['access-restricted-item'] ?? ''))) return null;
  const scan = data.files?.find(file => file.format === 'Single Page Processed JP2 ZIP' && !file.private);
  const count = Number(scan?.filecount ?? data.metadata.imagecount ?? data.metadata['number-of-pages']);
  if (!Number.isSafeInteger(count) || count < 1 || count > 1500) return null;
  const server = [data.server, data.d1, data.d2].find(host => /^(?:ia|dn)\d+\.[a-z]+\.archive\.org$/i.test(host));
  if (!server || !/^\/\d+\/items\/[\w.-]+$/.test(data.dir) || !data.dir.endsWith('/' + item.id)) return null;
  const base = 'https://' + server + '/BookReader/BookReaderImages.php?';
  const params = new URLSearchParams({ id: item.id, itemPath: data.dir, server, scale: '2' });
  return Array.from({ length: count }, (_, index) => base + params + '&page=n' + index);
}
