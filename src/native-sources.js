import { automaticSources, sameEdition, sourcePath, webSources } from '../reader/source-contract.mjs';
import { englishChapters } from './chapters.js';
import { descriptionText, plainText } from './html-text.js';

export function createNativeSources({ fetcher = (...args) => fetch(...args), base = new URL('/extensions/', import.meta.url).href } = {}) {
  const cache = new Map(), knownTitles = new Map();
  async function call(action, provider, options = {}, { refresh = false } = {}) {
    if (!Object.hasOwn(webSources, provider)) throw new Error('Unknown reading extension.');
    const url = new URL(action, base);
    url.searchParams.set('provider', provider);
    for (const [key, value] of Object.entries(options)) if (value !== undefined && value !== '') url.searchParams.set(key, value);
    const key = url.href, existing = cache.get(key);
    if (!refresh && existing?.until > Date.now()) return existing.promise;
    if (cache.size >= 100) cache.delete(cache.keys().next().value);
    const promise = fetcher(url.href, { signal: AbortSignal.timeout(120000) }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'The reading extension could not complete this request.');
      return data;
    }).catch(error => { cache.delete(key); throw error; });
    cache.set(key, { until: Date.now() + 180000, promise });
    return promise;
  }
  function series(value, provider) {
    if (value?.provider !== provider || value.key !== provider + ':' + value.id || !webSources[provider].formats.includes(value.type))
      throw new Error('The extension returned an invalid title.');
    sourcePath(provider, value.id);
    const title = plainText(value.title);
    if (!title || value.language !== 'en') throw new Error('The extension did not return an English source title.');
    knownTitles.set(value.key, title);
    if (knownTitles.size > 500) knownTitles.delete(knownTitles.keys().next().value);
    return { ...value, title, description: descriptionText(value.description), creator: plainText(value.creator),
      aliases: (value.aliases ?? []).map(plainText), year: value.year ?? '' };
  }
  async function search(provider, { query = '', page = 1, type, sort = 'popular' } = {}) {
    if (!webSources[provider] || type && !webSources[provider].formats.includes(type)) return { items: [], total: 0, hasNext: false };
    const result = await call('search', provider, { q: query, page, type, sort });
    if (!Array.isArray(result.items) || typeof result.hasNext !== 'boolean') throw new Error('The extension returned an invalid catalog.');
    return { ...result, items: result.items.map(item => series(item, provider)).filter(item => !type || type === item.type) };
  }
  async function item(provider, id, hint = {}) {
    sourcePath(provider, id);
    return series(await call('item', provider, { id, title: hint.title || knownTitles.get(provider + ':' + id) }), provider);
  }
  async function chapters(original) {
    const rows = await call('chapters', original.provider, { id: original.id });
    if (!Array.isArray(rows)) throw new Error('The extension did not return a full chapter index.');
    for (const row of rows) {
      sourcePath(original.provider, row.id, true);
      if (row.seriesKey !== original.key || row.key !== `source-chapter:${original.provider}:${original.id}:${row.id}`)
        throw new Error('The extension returned a chapter from another title.');
    }
    return englishChapters(rows.map(row => ({ ...row, title: plainText(row.title) })));
  }
  async function alternatives(original, providers = automaticSources(original.type)) {
    const queries = [...new Set([original.title, ...(original.aliases ?? [])].filter(Boolean))].slice(0, 3);
    const results = await Promise.allSettled(providers.filter(id => id !== original.provider && webSources[id]).map(async provider => {
      for (const query of queries) {
        const result = await search(provider, { query, type: original.type });
        const exact = [];
        for (const candidate of result.items.filter(candidate => sameEdition(original, candidate)).slice(0, 3)) {
          const detail = await item(provider, candidate.id);
          if (sameEdition(original, detail)) exact.push(detail);
        }
        if (exact.length === 1) return { series: exact[0], chapters: await chapters(exact[0]) };
        if (exact.length > 1) return null;
      }
      return null;
    }));
    return { choices: results.flatMap(row => row.status === 'fulfilled' && row.value ? [row.value] : []), failed: results.filter(row => row.status === 'rejected').length };
  }
  async function chapter(key, { refresh = false } = {}) {
    const [prefix, provider, seriesId, chapterId, extra] = String(key).split(':');
    if (prefix !== 'source-chapter' || extra !== undefined || !webSources[provider]) throw new Error('Invalid chapter.');
    sourcePath(provider, seriesId); sourcePath(provider, chapterId, true);
    const original = await item(provider, seriesId), index = await chapters(original);
    const position = index.findIndex(row => row.id === chapterId);
    if (position < 0) throw new Error('This source no longer lists the selected chapter.');
    const pages = await call('pages', provider, { id: seriesId, chapter: chapterId }, { refresh });
    const api = new URL(base);
    if (!Array.isArray(pages) || !pages.length || pages.length > 1200 || new Set(pages).size !== pages.length || pages.some(value => {
      try { const url = new URL(value); return url.origin !== api.origin || url.pathname !== api.pathname + 'image' || url.searchParams.get('provider') !== provider; }
      catch { return true; }
    })) throw new Error('The extension did not provide a complete page list.');
    return { series: original, current: { ...index[position], feedPage: Math.floor(position / 100) + 1 },
      next: index[position + 1] && { ...index[position + 1], feedPage: Math.floor((position + 1) / 100) + 1 }, pages };
  }
  return { search, item, chapters, alternatives, chapter };
}
