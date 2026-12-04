import { automaticSources, combinedChapters, rankReadingSources, sameEdition, sourcePath, webSources } from '../reader/source-contract.mjs';
import { chapterCoverage, englishChapters, matchingEnglishChapter } from './chapters.js';
import { descriptionText, plainText } from './html-text.js';
import { normalizeGenres, selectedGenre } from './genres.js';

export function createNativeSources({ fetcher = (...args) => fetch(...args), base = new URL('/extensions/', import.meta.url).href, timeout = 12000, retryDelay = 200, now = Date.now } = {}) {
  const cache = new Map(), profiles = new Map(), indexes = new Map(), proofs = new Map(), resolutions = new Map(), health = new Map();
  const waiting = [], activeProviders = new Map(); let activeProofs = 0;
  function drainProofs() {
    for (let i = waiting.length - 1; i >= 0; i--) if (waiting[i].deadline <= now()) waiting.splice(i, 1)[0].resolve(null);
    while (activeProofs < 4) {
      const at = waiting.findIndex(task => (activeProviders.get(task.provider) || 0) < 2);
      if (at < 0) break;
      const task = waiting.splice(at, 1)[0]; activeProofs++;
      activeProviders.set(task.provider, (activeProviders.get(task.provider) || 0) + 1);
      Promise.resolve().then(task.work).then(task.resolve, task.reject).finally(() => {
        activeProofs--; activeProviders.set(task.provider, activeProviders.get(task.provider) - 1); drainProofs();
      });
    }
  }
  const materialTask = (provider, work, deadline) => new Promise((resolve, reject) => { waiting.push({ provider, work, deadline, resolve, reject }); drainProofs(); });
  const put = (map, key, value, max = 80) => { if (map.size >= max) map.delete(map.keys().next().value); map.set(key, value); return value; };
  const healthy = provider => (health.get(provider)?.until ?? 0) <= now();
  async function request(url, deadline) {
    const controller = new AbortController(); let timer;
    try {
      return await Promise.race([
        fetcher(url, { signal: controller.signal }).then(async response => {
          const data = await response.json();
          if (!response.ok) { const error = new Error('Reading request unavailable.'); error.transient = response.status >= 500 || response.status === 429; throw error; }
          return data;
        }),
        new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); const error = new Error('Reading request timed out.'); error.transient = true; reject(error); }, Math.min(timeout, Math.max(1, deadline - now()))); }),
      ]);
    } finally { clearTimeout(timer); }
  }
  async function call(action, provider, options = {}, { refresh = false, deadline = Infinity } = {}) {
    if (now() >= deadline) throw new Error('Reading request expired.');
    if (!Object.hasOwn(webSources, provider)) throw new Error('Unknown reading extension.');
    if (!healthy(provider) && action === 'search') throw new Error('Reading request paused.');
    const url = new URL(action, base); url.searchParams.set('provider', provider);
    for (const [key, value] of Object.entries(options)) if (value !== undefined && value !== '') url.searchParams.set(key, value);
    const cacheUrl = new URL(url); cacheUrl.searchParams.delete('refresh');
    const key = cacheUrl.href, existing = cache.get(key);
    if (!refresh && existing?.until > now()) return existing.promise;
    const promise = (async () => {
      for (let attempt = 0; ; attempt++) {
        try { const value = await request(url.href, deadline); if (action === 'search') health.delete(provider); return value; }
        catch (error) {
          if (action !== 'availability' && attempt === 0 && error.transient !== false && now() + retryDelay < deadline) { if (retryDelay) await new Promise(resolve => setTimeout(resolve, retryDelay)); continue; }
          if (action === 'search' && now() < deadline) {
            const failures = (health.get(provider)?.failures ?? 0) + 1;
            health.set(provider, { failures, until: failures >= 2 ? now() + 30000 : 0 });
          }
          cache.delete(key); throw error;
        }
      }
    })();
    put(cache, key, { until: now() + 180000, promise }, 100);
    return promise;
  }
  function remember(value) {
    put(profiles, value.key, { value, until: now() + 180000 });
    return value;
  }
  function series(value, provider, listing = false) {
    if (value?.provider !== provider || value.key !== provider + ':' + value.id ||
      !(webSources[provider].formats.includes(value.type) || listing && value.type === '')) throw new Error('Invalid reading title.');
    sourcePath(provider, value.id);
    const title = plainText(value.title);
    if (!title || value.language !== 'en') throw new Error('An English reading title is required.');
    return remember({ ...value, genres: normalizeGenres(value.genres), title, description: descriptionText(value.description), creator: plainText(value.creator), aliases: (value.aliases ?? []).map(plainText), year: value.year ?? '' });
  }
  function chapterRows(rows, original) {
    if (!Array.isArray(rows)) throw new Error('A full chapter index is required.');
    for (const row of rows) {
      sourcePath(original.provider, row.id, true);
      if (original.provider === 'katana' && !row.id.startsWith(original.id + '.c') || original.provider === 'pill' && !row.id.startsWith(original.id.split('.')[0] + '-')) throw new Error('Invalid chapter association.');
      if (row.seriesKey !== original.key || row.key !== `source-chapter:${original.provider}:${original.id}:${row.id}`) throw new Error('Invalid chapter association.');
    }
    const value = englishChapters(rows.map(row => ({ ...row, title: plainText(row.title) })));
    put(indexes, original.key, { value, until: now() + 180000 }); return value;
  }
  async function search(provider, { query = '', page = 1, type, genre = '', sort = 'popular', deadline = Infinity } = {}) {
    if (!webSources[provider] || type && !webSources[provider].formats.includes(type)) return { items: [], total: 0, hasNext: false };
    const result = await call('search', provider, { q: query, page, type, genre: selectedGenre(genre), sort }, { deadline });
    if (!Array.isArray(result.items) || typeof result.hasNext !== 'boolean') throw new Error('Invalid reading catalog.');
    return { ...result, items: result.items.flatMap(value => { try { return [series(value, provider, true)]; } catch { return []; } }) };
  }
  async function item(provider, id, hint = {}) {
    sourcePath(provider, id);
    const existing = profiles.get(provider + ':' + id);
    if (existing?.until > now() && existing.value.chapterAvailability === 'verified') return existing.value;
    return series(await call('item', provider, { id, title: hint.title || existing?.value.title }), provider, true);
  }
  async function chapters(original) {
    const existing = indexes.get(original.key);
    if (existing?.until > now()) return existing.value;
    return chapterRows(await call('chapters', original.provider, { id: original.id }), original);
  }
  async function available(original, { deadline = Infinity } = {}) {
    const existing = proofs.get(original.key);
    if (existing?.until > now()) return existing.promise;
    const promise = materialTask(original.provider, async () => {
      const data = await call('availability', original.provider, { id: original.id, title: original.title }, { deadline });
      if (data.readable !== true) return null;
      const detail = series(data.series, original.provider), rows = chapterRows(data.chapters, detail);
      if (!rows.length || !Number.isFinite(data.verifiedAt)) return null;
      const verified = remember({ ...detail, chapterAvailability: 'verified', chapterCoverage: chapterCoverage(rows), availableChapters: rows.length, verifiedAt: data.verifiedAt });
      return { series: verified, chapters: rows };
    }, deadline).catch(() => { proofs.delete(original.key); return null; });
    put(proofs, original.key, { until: now() + 180000, promise }, 60);
    const result = await promise;
    if (!result) put(proofs, original.key, { until: now() + (now() >= deadline ? 1000 : 20000), promise: Promise.resolve(null) });
    return result;
  }
  async function alternatives(original, providers = automaticSources(original.type), { deadline = Infinity, satisfied } = {}) {
    deadline = Math.min(deadline, now() + 18000);
    const queries = [...new Set([original.title, ...(original.aliases ?? [])].filter(Boolean))].slice(0, 2);
    const completed = []; let closed = false, timer, finish;
    const sufficient = new Promise(resolve => { finish = () => resolve([]); });
    const pending = Promise.allSettled(providers.filter(provider => provider !== original.provider && healthy(provider)).map(async provider => {
      for (const query of queries) {
        if (closed || now() >= deadline) return null;
        const result = await search(provider, { query, type: original.type, deadline });
        if (closed || now() >= deadline) return null;
        const raw = result.items.filter(value => sameEdition(original, { ...value, type: value.type || original.type })).slice(0, 3);
        const checked = (await Promise.all((raw.length ? raw : result.items.slice(0, 2)).map(value => available(value, { deadline })))).filter(value => value && sameEdition(original, value.series));
        if (checked.length === 1) {
          if (!closed) { completed.push(checked[0]); if (satisfied?.(completed)) finish(); }
          return checked[0];
        }
        if (checked.length > 1) return null;
      }
      return null;
    }));
    const results = await Promise.race([pending, sufficient, new Promise(resolve => { timer = setTimeout(() => resolve([]), Math.max(0, deadline - now())); })]);
    closed = true; clearTimeout(timer);
    return { choices: completed, failed: results.filter(row => row.status === 'rejected').length };
  }
  async function resolve(original, { discover = false, deadline = Infinity } = {}) {
    const known = profiles.get(original.key)?.value;
    const expectedLast = Math.max(...[original, known].flatMap(value => [Number(value?.lastChapter) || 0,
      Number(value?.chapterCoverage?.lastAvailable) || 0, Number(value?.chapterCoverage?.expectedLast) || 0]));
    original = { ...original, ...known, readingOptions: [...new Map([...(original.readingOptions ?? []), ...(known?.readingOptions ?? [])].map(value => [value.key, value])).values()] };
    const prior = resolutions.get(original.key);
    if (!discover && prior?.until > now()) return prior.promise;
    const promise = (async () => {
      const candidates = [original, ...(original.readingOptions ?? []), ...(original.alternativeSources ?? [])].filter(value => webSources[value.provider]);
      const unique = [...new Map(candidates.map(value => [value.key, value])).values()];
      let choices = [];
      const complete = () => choices.length > 0 && chapterCoverage(combinedChapters(choices), expectedLast).complete;
      // A usable primary edition must not wait for duplicate indexes or backup searches.
      for (const candidate of unique) {
        const value = await available(candidate, { deadline });
        if (value && (!original.type || value.series.type === original.type) &&
          (value.series.key === original.key || sameEdition(original, value.series))) choices.push(value);
        if (!discover && complete()) break;
      }
      if (discover || !complete()) {
        const checked = new Set(choices.map(value => value.series.provider));
        const extra = await alternatives(original, automaticSources(original.type).filter(provider => !checked.has(provider)), {
          deadline, ...(!discover ? { satisfied: extra => chapterCoverage(combinedChapters([...choices, ...extra]), expectedLast).complete } : {}),
        });
        choices.push(...extra.choices);
      }
      choices = rankReadingSources([...new Map(choices.map(value => [value.series.key, value])).values()], expectedLast);
      if (!choices.length) throw new Error('No readable English edition.');
      const chapters = combinedChapters(choices);
      const coverage = chapterCoverage(chapters, Math.max(...choices.map(value => value.latest), expectedLast));
      if (!coverage.complete) throw new Error('No continuous English chapter edition.');
      const result = { series: remember({ ...choices[0].series, chapterCoverage: coverage, availableChapters: chapters.length, readingOptions: choices.map(value => value.series), editionKeys: choices.map(value => value.series.key) }), chapters, choices };
      for (const choice of choices) put(resolutions, choice.series.key, { until: now() + 180000, promise: Promise.resolve(result) });
      return result;
    })().catch(error => { resolutions.delete(original.key); throw error; });
    put(resolutions, original.key, { until: now() + 180000, promise }); return promise;
  }
  function validatePages(pages, provider) {
    const api = new URL(base);
    if (!Array.isArray(pages) || !pages.length || pages.length > 1200 || new Set(pages).size !== pages.length || pages.some(value => {
      try { const url = new URL(value); return url.origin !== api.origin || url.pathname !== api.pathname + 'image' || url.searchParams.get('provider') !== provider; } catch { return true; }
    })) throw new Error('The extension did not provide a complete page list.');
    return pages;
  }
  async function openChapter(key, { refresh = false } = {}) {
    const [prefix, provider, seriesId, chapterId, extra] = String(key).split(':');
    if (prefix !== 'source-chapter' || extra !== undefined || !webSources[provider]) throw new Error('Invalid chapter.');
    sourcePath(provider, seriesId); sourcePath(provider, chapterId, true);
    const original = await item(provider, seriesId), index = await chapters(original);
    const position = index.findIndex(row => row.id === chapterId);
    if (position < 0) { const error = new Error('This source no longer lists the selected chapter.'); error.invalidChapter = true; throw error; }
    const pages = validatePages(await call('pages', provider, { id: seriesId, chapter: chapterId, ...(refresh ? { refresh: '1' } : {}) }, { refresh }), provider);
    const resolved = resolutions.get(original.key);
    const unified = resolved?.until > now() ? await resolved.promise : null;
    const all = unified?.chapters ?? index;
    const logical = matchingEnglishChapter(all, index[position], index) ?? index[position];
    const at = Math.max(0, all.findIndex(row => row.key === logical.key));
    return { series: unified ? { ...original, readingOptions: unified.series.readingOptions, editionKeys: unified.series.editionKeys } : original,
      current: { ...index[position], feedPage: Math.floor(at / 100) + 1 }, next: all[at + 1] && { ...all[at + 1], feedPage: Math.floor((at + 1) / 100) + 1 }, pages, index: all };
  }
  async function fallbackChapter(original, current, { exclude = [], index = [] } = {}) {
    const resolved = await resolve(original, { discover: true });
    for (const choice of resolved.choices.filter(value => !exclude.includes(value.series.provider))) {
      const match = matchingEnglishChapter(choice.chapters, current, index);
      if (!match) continue;
      try { return await openChapter(match.key, { refresh: true }); } catch { /* Try the next exact edition internally. */ }
    }
    throw new Error('No readable matching chapter.');
  }
  async function chapter(key, options = {}) {
    const [prefix, provider, seriesId, chapterId, extra] = String(key).split(':');
    if (prefix !== 'source-chapter' || extra !== undefined || !webSources[provider]) throw new Error('Invalid chapter.');
    sourcePath(provider, seriesId); sourcePath(provider, chapterId, true);
    try { return await openChapter(key, options); }
    catch (error) {
      if (error.invalidChapter && !options.hint) throw error;
      const seriesKey = provider + ':' + seriesId;
      const hint = options.hint;
      const original = profiles.get(seriesKey)?.value ?? (hint?.title ? { ...hint, key: seriesKey, provider, id: seriesId,
        title: hint.title.replace(/\s+·\s+(?:chapter|episode|ch\.?)[\s\S]*$/i, ''), language: 'en' } : null);
      const index = indexes.get(seriesKey)?.value ?? [];
      const encoded = sourcePath(provider, chapterId, true);
      const number = /(?:chapter[-\s]*|\.c)(\d+(?:\.\d+)?)/i.exec(encoded)?.[1] ?? /(?:chapter|episode|ch\.?)\s*(\d+(?:\.\d+)?)/i.exec(hint?.title || '')?.[1];
      const current = index.find(row => row.id === chapterId) ?? (hint && number ? { id: chapterId, key: String(key), number, volume: '', language: 'en' } : null);
      if (!original?.title || !current) throw error;
      try { return await fallbackChapter(original, current, { exclude: [provider], index }); } catch { throw error; }
    }
  }
  return { search, item, chapters, available, alternatives, resolve, chapter, fallbackChapter, remember, healthy };
}
