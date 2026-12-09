import { automaticSources, exactTitleMatch, exactTitleOrder, sameEdition } from '../reader/source-contract.mjs';
import { matchesGenre } from './genres.js';

const FRESH = 15 * 60 * 1000, KEEP = 24 * 60 * 60 * 1000;
const keyFor = o => JSON.stringify([o.type || '', o.genre || '', o.query?.trim() || '', o.sort || 'popular', o.page || 1, o.size || 15, o.providers || []]);
const verified = item => item?.chapterAvailability === 'verified' && item.chapterCoverage?.complete && item.readability?.openingPage === true;
const indexedMatch = (item, exact) => item?.chapterAvailability === 'indexed' && item.chapterCoverage?.complete && item.availableChapters > 0 && exact?.(item);
const accepts = (item, o) => item?.key && item.title && item.language === 'en' && ['manga', 'manhwa', 'manhua'].includes(item.type) &&
  (!o.type || item.type === o.type) && matchesGenre(item, o.genre);
const titleOrder = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
const updateTime = item => item.updatedAt || (item.year && Date.UTC(Number(item.year), 0, 1)) || 0;
const recentOrder = (a, b) => updateTime(b) - updateTime(a);
const relevanceMatch = options => options.query?.trim() && (!options.sort || options.sort === 'popular') ? exactTitleMatch(options.query) : null;
const orderFor = (options, provider) => options.sort === 'title' ? titleOrder
  : options.sort === 'recent' && (provider === 'pill' || provider === 'katana' && options.query) ? recentOrder : null;

// Each page uses one provider. Keep the cursor separate from the number of matches in that page.
export function createReadableCatalog({ reader, providersFor = automaticSources, storage, now = Date.now, budget = 18000, concurrency = 3,
  maxPages = 2, providerBudget = 6000, candidateBudget = 5000 } = {}) {
  try { storage ??= globalThis.localStorage; } catch { /* Optional persistence. */ }
  const sessions = new Map(), storageKey = 'zukimanga-readable-catalog-v6';
  let saved = {};
  try { saved = JSON.parse(storage?.getItem(storageKey) || '{}'); if (!saved || Array.isArray(saved) || typeof saved !== 'object') saved = {}; } catch { /* Optional cache. */ }
  const providersForOptions = options => options.providers ?? providersFor(options.type);
  const entryFor = key => saved[key]?.keepUntil > now() ? saved[key] : null;

  function cached(options) {
    const entry = entryFor(keyFor(options));
    if (!Array.isArray(entry?.result?.items)) return null;
    const allowed = providersForOptions(options);
    const exact = relevanceMatch(options);
    const firstPageExact = options.page > 1 ? null : exact;
    const items = entry.result.items.filter(item => allowed.includes(item.provider) && accepts(item, options) && (verified(item) || indexedMatch(item, firstPageExact)));
    if (!items.length) return null;
    const compare = exact ? exactTitleOrder(exact) : orderFor(options, entry.result.selectedProvider);
    if (compare) items.sort(compare);
    for (const item of items) reader.remember?.(item);
    return { ...entry.result, items, cached: true };
  }

  async function bounded(work, deadline) {
    let timer;
    try {
      return await Promise.race([Promise.resolve().then(work), new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('Catalog deadline')), Math.max(1, deadline - now()));
      })]);
    } finally { clearTimeout(timer); }
  }

  async function loadPage(options, { active, publish }, old) {
    const key = keyFor(options), size = options.size || 15, page = options.page || 1;
    const prior = page > 1 ? entryFor(keyFor({ ...options, page: page - 1 }))?.result : null;
    const providers = providersForOptions(options);
    const order = prior?.selectedProvider && providers.includes(prior.selectedProvider)
      ? providers.slice(providers.indexOf(prior.selectedProvider)) : providers;
    const seen = prior?.seenEditions ?? [], seenKeys = prior?.seenKeys ?? [];
    const attempted = new Set(seenKeys), sources = new Set(), failedSources = new Set();
    const end = now() + budget;
    const exact = relevanceMatch(options), preferExact = page === 1 ? exact : null;
    const byExact = exact && exactTitleOrder(exact);
    const lookup = (provider, page, deadline) => bounded(() => reader.search(provider, { ...options, page, deadline }), deadline);
    const backups = new Map();
    let emptyPage, relatedPage;

    function startBackups() {
      if (backups.size || !active() || now() >= end) return;
      const deadline = Math.min(end, now() + providerBudget + candidateBudget);
      for (const provider of order.slice(1)) {
        const request = lookup(provider, 1, deadline);
        void request.catch(() => {});
        backups.set(provider, request);
      }
    }

    function snapshot(items = [], selectedProvider, continuation, loading = false) {
      return { items, total: items.length, hasNext: Boolean(continuation && !continuation.exhausted), estimated: true, loading,
        sources: [...sources], failedSources: [...failedSources], selectedProvider, continuation,
        seenKeys: [...seenKeys, ...items.map(item => item.key)].slice(-1500),
        seenEditions: [...seen, ...items.map(({ title, aliases, type, year }) => ({ title, aliases, type, year }))].slice(-500) };
    }

    for (const provider of order) {
      if (!active() || now() >= end) break;
      let deadline = Math.min(end, now() + providerBudget);
      const cursor = { ...(prior?.selectedProvider === provider && prior.continuation
        ? prior.continuation : { page: prior ? 1 : page, offset: 0, exhausted: false }) };
      const ranked = [];
      let visible = [], rank = 0, readPage = false;
      const compare = byExact || orderFor(options, provider);

      for (let fetched = 0; fetched < maxPages && !cursor.exhausted && visible.length < size && active() && now() < deadline; fetched++) {
        let response;
        const primaryLookup = preferExact && provider === order[0] && order.length > 1 && !fetched;
        // Keep fast exact matches on the first provider and overlap backup lookups when that search stalls.
        const timer = primaryLookup ? setTimeout(startBackups, Math.min(1500, providerBudget / 2)) : undefined;
        try {
          const prefetched = cursor.page === 1 && backups.get(provider);
          response = prefetched ? await bounded(() => prefetched, deadline) : await lookup(provider, cursor.page, deadline);
        } catch { failedSources.add(provider); break; }
        finally { clearTimeout(timer); }
        if (!active()) break;
        sources.add(provider);
        readPage = true;
        const candidates = response.items ?? [];
        if (primaryLookup && !candidates.some(exact)) startBackups();
        const rows = byExact ? candidates.toSorted(byExact) : candidates;
        const pending = new Map();
        // Give title checks a fresh window when the provider's search uses most of its time.
        if (options.query && !fetched && rows.length) deadline = Math.min(end, Math.max(deadline, now() + candidateBudget));
        let at = cursor.offset;
        while (active()) {
          while (at < rows.length && pending.size < concurrency && visible.length + pending.size < size && now() < deadline) {
            const candidate = rows[at++];
            if (attempted.has(candidate.key) || candidate.type && options.type && candidate.type !== options.type ||
                candidate.language && candidate.language !== 'en' || candidate.genreEvidence === 'directory' && !matchesGenre(candidate, options.genre)) continue;
            attempted.add(candidate.key);
            const position = rank++, limit = Math.min(deadline, now() + candidateBudget);
            const check = preferExact?.(candidate) && reader.available
              ? () => reader.available(candidate, { deadline: limit })
              : () => reader.qualify(candidate, { deadline: limit, type: options.type, genre: options.genre });
            pending.set(position, bounded(check, limit)
              .then(choice => ({ position, value: choice?.series ?? choice }), () => ({ position })));
          }
          if (!pending.size) break;
          const { position, value } = await Promise.race(pending.values());
          pending.delete(position);
          if (!active() || !accepts(value, options) || (!verified(value) && !indexedMatch(value, preferExact)) || seen.some(item => sameEdition(item, value))) continue;
          const item = { ...value, readingOptions: [], alternativeSources: [], editionKeys: [value.key] };
          ranked.push({ position, item: reader.remember?.(item) ?? item });
          ranked.sort((a, b) => a.position - b.position);
          const unique = [];
          for (const row of ranked) if (!unique.some(item => sameEdition(item, row.item))) unique.push(row.item);
          visible = compare ? unique.sort(compare) : unique;
          const foundExact = preferExact && visible.some(exact);
          if (!preferExact || foundExact) deadline = end;
          if ((!relatedPage || foundExact) && (!old || visible.length >= old.items.length || foundExact)) {
            publish(snapshot(visible, provider, undefined, true));
          }
        }
        cursor.offset = at;
        if (at >= rows.length) {
          cursor.page++;
          cursor.offset = 0;
          cursor.exhausted = !response.hasNext;
        }
      }

      if (visible.length) {
        const result = snapshot(visible, provider, cursor);
        if (!preferExact || visible.some(exact)) return result;
        relatedPage ??= result;
      }
      if (readPage && !cursor.exhausted && !emptyPage) emptyPage = { provider, cursor };
    }

    if (relatedPage) return { ...relatedPage, sources: [...sources], failedSources: [...failedSources] };
    if (old) return old;
    return snapshot([], emptyPage?.provider, emptyPage?.cursor);
  }

  async function search(options = {}, { onUpdate, signal } = {}) {
    const key = keyFor(options);
    if (signal?.aborted) return { items: [], hasNext: false };
    let session = sessions.get(key);
    if (!session) {
      const old = cached(options);
      if (old && entryFor(key).until > now()) { onUpdate?.(old); return old; }
      const clients = new Set();
      const active = () => [...clients].some(client => !client.signal?.aborted);
      session = { clients, latest: old };
      const publish = result => {
        session.latest = result;
        for (const client of clients) if (!client.signal?.aborted) client.onUpdate?.(result);
      };
      session.task = Promise.resolve().then(async () => {
        const result = await loadPage(options, { active, publish }, old);
        // Abandoned views and stale fallback data must not renew the shelf cache.
        if (active() && result !== old && (result.items.length || result.hasNext)) {
          const time = now();
          const until = result.items.reduce((limit, item) => Math.min(limit, (item.readability?.checkedAt ?? time) + FRESH), time + FRESH);
          delete saved[key];
          saved[key] = { result, until, keepUntil: time + (result.items.length ? KEEP : FRESH) };
          saved = Object.fromEntries(Object.entries(saved).filter(([, entry]) => entry.keepUntil > time).slice(-16));
          try { const encoded = JSON.stringify(saved); if (encoded.length < 2000000) storage?.setItem(storageKey, encoded); } catch { /* Optional persistence. */ }
        }
        publish(result);
        return result;
      }).finally(() => { sessions.delete(key); });
      sessions.set(key, session);
    }
    const client = { onUpdate, signal };
    session.clients.add(client);
    try {
      if (session.latest) onUpdate?.(session.latest);
      return await session.task;
    } finally { session.clients.delete(client); }
  }
  return { search, cached };
}
