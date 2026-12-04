import { automaticSources, sameEdition } from '../reader/source-contract.mjs';
import { matchesGenre } from './genres.js';

const FRESH = 15 * 60 * 1000, KEEP = 24 * 60 * 60 * 1000;
// One provider per page. Index/page checks are bounded, shared and persisted by the reader.
export function createReadableCatalog({ reader, providersFor = automaticSources, storage, now = Date.now, budget = 24000, concurrency = 2, maxPages = 2, providerBudget = 6000 } = {}) {
  try { storage ??= globalThis.localStorage; } catch { /* Optional persistence. */ }
  const sessions = new Map(), storageKey = 'zukimanga-readable-catalog-v5';
  let saved = {};
  try { saved = JSON.parse(storage?.getItem(storageKey) || '{}'); if (!saved || Array.isArray(saved) || typeof saved !== 'object') saved = {}; } catch { /* Optional cache. */ }
  const signature = o => JSON.stringify([o.type || '', o.genre || '', o.query?.trim() || '', o.sort || 'popular', o.page || 1, o.size || 15, o.providers || []]);
  const verified = item => item?.chapterAvailability === 'verified' && item.chapterCoverage?.complete && item.readability?.openingPage === true;
  const accepts = (item, o) => item?.key && item.title && item.language === 'en' && ['manga', 'manhwa', 'manhua'].includes(item.type) &&
    (!o.type || item.type === o.type) && matchesGenre(item, o.genre);
  function cached(options) {
    const entry = saved[signature(options)];
    if (!entry || entry.keepUntil <= now() || !Array.isArray(entry.result?.items)) return null;
    const allowed = options.providers ?? providersFor(options.type);
    const items = entry.result.items.filter(item => allowed.includes(item.provider) && accepts(item, options) && verified(item));
    for (const item of items) reader.remember?.(item);
    return items.length ? { ...entry.result, items, cached: true } : null;
  }
  async function search(options = {}, { onUpdate } = {}) {
    const key = signature(options), previous = sessions.get(key);
    if (previous) { const result = await previous; onUpdate?.(result); return result; }
    const old = cached(options), size = options.size || 15, page = options.page || 1;
    if (old) { onUpdate?.(old); if (saved[key].until > now()) return old; }
    const prior = page > 1 ? saved[signature({ ...options, page: page - 1 })]?.result : null;
    const providers = options.providers ?? providersFor(options.type);
    const seen = [...(prior?.seenEditions ?? [])], seenKeys = new Set(prior?.seenKeys ?? []);
    // Continue the chosen source; never insert a second source's duplicates into the same page.
    const order = prior?.selectedProvider && providers.includes(prior.selectedProvider)
      ? providers.slice(providers.indexOf(prior.selectedProvider)) : providers;
    const task = (async () => {
      const end = now() + budget, failedSources = [];
      let selectedProvider, continuation, visible = [], hasNext = false, sources = [], refreshed = false;
      const snapshot = () => ({ items: visible, total: visible.length, hasNext, estimated: true, sources, failedSources,
        selectedProvider, continuation, seenKeys: [...seenKeys, ...visible.map(item => item.key)].slice(-1500),
        seenEditions: [...seen, ...visible.map(({ title, aliases, type, year }) => ({ title, aliases, type, year }))].slice(-500) });
      // Even injected/test readers must respect the deadline; late results never change a finished shelf.
      async function bounded(work, deadline) {
        let timer;
        try { return await Promise.race([Promise.resolve().then(work), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Catalog deadline')), Math.max(1, deadline - now())); })]); }
        finally { clearTimeout(timer); }
      }
      for (const provider of order) {
        if (now() >= end) break;
        let deadline = Math.min(end, now() + providerBudget);
        const cursor = prior?.selectedProvider === provider ? { ...prior.continuation } : { page: page === 1 ? 1 : page, offset: 0, exhausted: false };
        if (cursor.exhausted) continue;
        let hadResponse = false, stopped = false;
        const ranked = new Map();
        for (let fetched = 0; fetched < maxPages && !cursor.exhausted && !stopped && now() < deadline; fetched++) {
          let response;
          try { response = await bounded(() => reader.search(provider, { ...options, page: cursor.page, deadline }), deadline); }
          catch { failedSources.push(provider); break; }
          hadResponse = true; sources.push(provider);
          const rows = response.items ?? [];
          const start = cursor.offset || 0;
          for (let at = start; at < rows.length && visible.length < size && now() < deadline;) {
            // Small batches preserve source order and avoid scanning an entire catalog in parallel.
            const count = Math.min(Math.max(1, concurrency), size - visible.length, rows.length - at);
            const batch = rows.slice(at, at + count);
            await Promise.all(batch.map(async (candidate, offset) => {
              if (seenKeys.has(candidate.key) || seen.some(value => sameEdition(value, candidate)) ||
                  candidate.type && options.type && candidate.type !== options.type ||
                  candidate.genres?.length && !matchesGenre(candidate, options.genre)) return;
              let choice;
              try { choice = await bounded(() => reader.qualify(candidate, { deadline, type: options.type, genre: options.genre }), deadline); } catch { return; }
              const value = choice?.series ?? choice;
              if (!accepts(value, options) || !verified(value) || seen.some(item => sameEdition(item, value))) return;
              const item = { ...value, readingOptions: [], alternativeSources: [], editionKeys: [value.key] };
              ranked.set(fetched * 10000 + at + offset, reader.remember?.(item) ?? item);
              visible = [];
              for (const [, row] of [...ranked].sort((a,b) => a[0]-b[0])) if (!visible.some(value => sameEdition(value, row))) visible.push(row);
              visible = visible.slice(0, size); selectedProvider = provider; deadline = end;
              onUpdate?.(snapshot());
            }));
            for (const candidate of batch) seenKeys.add(candidate.key);
            at += count; cursor.offset = at;
            hasNext = at < rows.length || Boolean(response.hasNext); selectedProvider = provider;
            continuation = { ...cursor, ...(at >= rows.length ? { page: cursor.page + 1, offset: 0, exhausted: !response.hasNext } : {}) };
            if (visible.length) { deadline = end; onUpdate?.(snapshot()); }
          }
          if (cursor.offset >= rows.length || !rows.length) { cursor.page++; cursor.offset = 0; cursor.exhausted = !response.hasNext; }
          else stopped = true;
          continuation = { ...cursor }; hasNext = !cursor.exhausted;
          if (visible.length >= size) break;
        }
        // Any usable primary result suppresses backup catalog requests, even for a short page.
        if (visible.length) { selectedProvider = provider; refreshed = true; break; }
        if (hadResponse) refreshed = true;
      }
      if (!visible.length && old) { visible = old.items; hasNext = old.hasNext; selectedProvider = old.selectedProvider; continuation = old.continuation; refreshed = false; }
      const result = snapshot();
      // An outage must not renew stale proof lifetimes or poison the cache with an empty shelf.
      if (visible.length) saved[key] = { result, until: refreshed ? Math.min(now() + FRESH, ...visible.map(item => (item.readability?.checkedAt ?? now()) + FRESH)) : saved[key]?.until ?? now(), keepUntil: refreshed ? now() + KEEP : saved[key]?.keepUntil ?? now() };
      saved = Object.fromEntries(Object.entries(saved).filter(([, entry]) => entry.keepUntil > now()).slice(-16));
      try { const encoded = JSON.stringify(saved); if (encoded.length < 2000000) storage?.setItem(storageKey, encoded); } catch { /* Reading works without persistence. */ }
      onUpdate?.(result); return result;
    })();
    sessions.set(key, task);
    try { return await task; } finally { if (sessions.get(key) === task) sessions.delete(key); }
  }
  return { search, cached };
}
