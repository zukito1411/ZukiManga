import { automaticSources, rankReadingSources, sameEdition } from '../reader/source-contract.mjs';

// Searches are independent; an unavailable provider cannot discard another provider's verified material.
export function createReadableCatalog({ reader, providersFor = automaticSources, storage, now = Date.now, budget = 25000, concurrency = 4 } = {}) {
  try { storage ??= globalThis.localStorage; } catch { /* Private browsing can disable storage. */ }
  const sessions = new Map();
  const storageKey = 'zukimanga-readable-catalog-v1';
  let saved = {};
  try { saved = JSON.parse(storage?.getItem(storageKey) || '{}'); if (!saved || Array.isArray(saved) || typeof saved !== 'object') saved = {}; } catch { /* Optional on-device cache. */ }
  const signature = options => JSON.stringify([options.type || '', options.query?.trim() || '', options.sort || 'popular', options.page || 1, options.size || 15, options.providers || []]);
  function publish(checked, size) {
    const groups = [];
    for (const choice of checked) {
      const matches = groups.filter(group => group.every(value => sameEdition(choice.series, value.series)));
      if (matches.length === 1) matches[0].push(choice); else groups.push([choice]);
    }
    return groups.map(group => {
      const ordered = rankReadingSources(group);
      const item = { ...ordered[0].series, readingOptions: ordered.map(value => value.series), editionKeys: ordered.map(value => value.series.key), chapterAvailability: 'verified', availableChapters: ordered[0].chapters.length };
      reader.remember?.(item); return item;
    }).slice(0, size);
  }
  function cached(options) {
    const entry = saved[signature(options)];
    if (!entry || entry.until <= now() || !Array.isArray(entry.result?.items)) return null;
    const items = entry.result.items.filter(item => item.language === 'en' && item.chapterAvailability === 'verified' && item.availableChapters > 0 && reader.healthy?.(item.provider) !== false);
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
      const queue = [], started = new Map();
      let active = 0, completedSearches = 0;
      let finish;
      const completion = new Promise(resolve => { finish = resolve; });
      function result() { return { items: publish(checked, size), total: checked.length, hasNext, estimated: true, sources: [...sources], failedSources: [...failed], federated: true }; }
      function update() { if (!closed) onUpdate?.(result()); }
      function settle() { if (!closed && completedSearches === providers.length && !queue.length && !active) { closed = true; finish(result()); } }
      function pump() {
        while (!closed && active < concurrency && queue.length && now() < end) {
          queue.sort((a, b) => (started.get(a.provider) || 0) - (started.get(b.provider) || 0));
          const candidate = queue.shift(); active++; started.set(candidate.provider, (started.get(candidate.provider) || 0) + 1);
          Promise.resolve().then(() => reader.available(candidate)).then(value => {
            if (closed || !value || !value.chapters.length || options.type && value.series.type !== options.type) return;
            checked.push(value); update();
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
