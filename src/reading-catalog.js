import { automaticSources, combinedChapters, rankReadingSources, sameEdition } from '../reader/source-contract.mjs';
import { chapterCoverage } from './chapters.js';
import { matchesGenre } from './genres.js';

// Searches are independent; an unavailable provider cannot discard another provider's verified material.
export function createReadableCatalog({ reader, providersFor = automaticSources, storage, now = Date.now, budget = 25000, concurrency = 4 } = {}) {
  try { storage ??= globalThis.localStorage; } catch { /* Private browsing can disable storage. */ }
  const sessions = new Map();
  const storageKey = 'zukimanga-readable-catalog-v2';
  let saved = {};
  try { saved = JSON.parse(storage?.getItem(storageKey) || '{}'); if (!saved || Array.isArray(saved) || typeof saved !== 'object') saved = {}; } catch { /* Optional on-device cache. */ }
  const signature = options => JSON.stringify([options.type || '', options.genre || '', options.query?.trim() || '', options.sort || 'popular', options.page || 1, options.size || 15, options.providers || []]);
  function publish(checked, size, genre) {
    const groups = [];
    for (const choice of checked) {
      const matches = groups.filter(group => group.every(value => sameEdition(choice.series, value.series)));
      if (matches.length === 1) matches[0].push(choice); else groups.push([choice]);
    }
    return groups.flatMap(group => {
      const ordered = rankReadingSources(group);
      const chapters = combinedChapters(ordered);
      const coverage = chapterCoverage(chapters, Math.max(...ordered.map(value => value.latest)));
      if (!coverage.complete || !group.some(value => matchesGenre(value.series, genre))) return [];
      const item = { ...ordered[0].series, genres: [...new Set(group.flatMap(value => value.series.genres ?? []))], readingOptions: ordered.map(value => value.series), editionKeys: ordered.map(value => value.series.key), chapterAvailability: 'verified', chapterCoverage: coverage, availableChapters: chapters.length };
      reader.remember?.(item); return [item];
    }).slice(0, size);
  }
  function cached(options) {
    const entry = saved[signature(options)];
    if (!entry || entry.until <= now() || !Array.isArray(entry.result?.items)) return null;
    const items = entry.result.items.filter(item => item.language === 'en' && item.chapterAvailability === 'verified' && item.chapterCoverage?.complete === true &&
      (!options.type || item.type === options.type) && matchesGenre(item, options.genre) && reader.healthy?.(item.provider) !== false);
    for (const item of items) reader.remember?.(item);
    return items.length ? { ...entry.result, items, cached: true } : null;
  }
  async function search(options = {}, { onUpdate } = {}) {
    const key = signature(options), previous = sessions.get(key);
    if (previous?.until > now()) return previous.promise;
    const size = options.size || 15;
    const promise = (async () => {
      const start = now(), end = start + budget, providers = options.providers ?? providersFor(options.type);
      const old = cached(options); if (old) onUpdate?.(old);
      const checked = [], sources = [], failed = [];
      let hasNext = false, closed = false, timer;
      const seen = new Set();
      const verified = new Set();
      function accept(value) {
        if (!value?.chapters?.length || verified.has(value.series.key) || !['manga', 'manhwa', 'manhua'].includes(value.series.type) ||
          value.series.language !== 'en' || options.type && value.series.type !== options.type) return;
        verified.add(value.series.key); checked.push(value);
      }
      const queue = [], started = new Map();
      let active = 0, completedSearches = 0;
      let finish;
      const completion = new Promise(resolve => { finish = resolve; });
      function result() { const items = publish(checked, size, options.genre); return { items, total: items.length, hasNext, estimated: true, sources: [...sources], failedSources: [...failed], federated: true }; }
      function update() { if (!closed) onUpdate?.(result()); }
      function settle() { if (!closed && completedSearches === providers.length && !queue.length && !active) { closed = true; finish(result()); } }
      function pump() {
        while (!closed && active < concurrency && queue.length && now() < end) {
          queue.sort((a, b) => (started.get(a.provider) || 0) - (started.get(b.provider) || 0));
          const candidate = queue.shift(); active++; started.set(candidate.provider, (started.get(candidate.provider) || 0) + 1);
          Promise.resolve().then(() => reader.available(candidate)).then(async value => {
            if (closed || !value) return;
            accept(value); update();
            if (!chapterCoverage(value.chapters).complete && reader.resolve) {
              // An incomplete search result may have a complete matching edition on a different catalog page.
              const resolved = await reader.resolve(value.series, { discover: true }).catch(() => null);
              if (!closed && resolved) { resolved.choices.forEach(accept); update(); }
            }
          }).catch(() => { /* Unverified material is excluded. */ }).finally(() => { active--; pump(); settle(); });
        }
        settle();
      }
      timer = setTimeout(() => { if (!closed) { closed = true; finish(result()); } }, budget);
      for (const provider of providers) {
        Promise.resolve().then(() => reader.search(provider, options)).then(response => {
          if (closed) return;
          sources.push(provider); hasNext ||= response.hasNext;
          // Keep cold-start work bounded. Later pages and searches verify further titles on demand.
          for (const item of response.items.slice(0, Math.max(size * 2, 12))) {
            if (seen.has(item.key)) continue;
            seen.add(item.key); queue.push(item);
          }
          pump();
        }).catch(() => { failed.push(provider); }).finally(() => { completedSearches++; settle(); });
      }
      if (!providers.length) { closed = true; finish(result()); }
      const value = await completion; clearTimeout(timer);
      if (value.items.length) {
        saved[key] = { result: value, until: now() + 180000 };
        const entries = Object.entries(saved).filter(([, value]) => value.until > now()).slice(-12);
        saved = Object.fromEntries(entries);
        try { const encoded = JSON.stringify(saved); if (encoded.length < 500000) storage?.setItem(storageKey, encoded); } catch { /* Reading works without persistence. */ }
      }
      return value;
    })();
    sessions.set(key, { until: now() + 20000, promise });
    if (sessions.size > 30) sessions.delete(sessions.keys().next().value);
    return promise;
  }
  return { search, cached };
}
