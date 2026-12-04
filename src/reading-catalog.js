import { automaticSources, combinedChapters, rankReadingSources, sameEdition } from '../reader/source-contract.mjs';
import { chapterCoverage } from './chapters.js';
import { matchesGenre } from './genres.js';

const FRESH = 15 * 60 * 1000, KEEP = 24 * 60 * 60 * 1000;

// Fill a logical page from verified material, carrying source cursors across pages.
export function createReadableCatalog({ reader, providersFor = automaticSources, storage, now = Date.now, budget = 25000, concurrency = 4, maxPages = 3 } = {}) {
  try { storage ??= globalThis.localStorage; } catch { /* Optional on-device persistence. */ }
  const sessions = new Map(), storageKey = 'zukimanga-readable-catalog-v2';
  let saved = {};
  try { saved = JSON.parse(storage?.getItem(storageKey) || '{}'); if (!saved || Array.isArray(saved) || typeof saved !== 'object') saved = {}; } catch { /* Optional cache. */ }
  const signature = options => JSON.stringify([options.type || '', options.genre || '', options.query?.trim() || '', options.sort || 'popular', options.page || 1, options.size || 15, options.providers || []]);
  const keepUntil = entry => entry.keepUntil ?? entry.until + KEEP - 180000;
  function cached(options) {
    const entry = saved[signature(options)];
    if (!entry || keepUntil(entry) <= now() || !Array.isArray(entry.result?.items)) return null;
    const items = entry.result.items.filter(item => item.language === 'en' && item.chapterAvailability === 'verified' && item.chapterCoverage?.complete === true &&
      (!options.type || item.type === options.type) && matchesGenre(item, options.genre) &&
      (!Number.isFinite(item.verifiedAt) || item.verifiedAt + KEEP > now()));
    for (const item of items) reader.remember?.(item);
    return items.length ? { ...entry.result, items, cached: true } : null;
  }
  function groupItem(choices, genre, expectedLast = 0) {
    const ordered = rankReadingSources(choices, expectedLast);
    const chapters = choices.length === 1 ? choices[0].chapters : combinedChapters(ordered);
    const coverage = chapterCoverage(chapters, Math.max(expectedLast, ...ordered.map(value => value.latest)));
    if (!coverage.complete || !choices.some(value => matchesGenre(value.series, genre))) return null;
    const item = { ...ordered[0].series, genres: [...new Set(choices.flatMap(value => value.series.genres ?? []))],
      readingOptions: ordered.map(value => value.series), editionKeys: ordered.map(value => value.series.key),
      chapterAvailability: 'verified', chapterCoverage: coverage, availableChapters: chapters.length };
    reader.remember?.(item); return item;
  }
  async function search(options = {}, { onUpdate } = {}) {
    const key = signature(options), previous = sessions.get(key);
    if (previous?.until > now()) return previous.promise;
    const size = options.size || 15, old = cached(options);
    if (old) onUpdate?.(old);
    if (old?.items.length >= size && saved[key].until > now()) return old;
    const page = options.page || 1, prior = page > 1 ? saved[signature({ ...options, page: page - 1 })]?.result : null;
    const seenEditions = prior?.seenEditions ?? [];
    const seenKeys = new Set(prior?.seenKeys ?? []);
    const providers = options.providers ?? providersFor(options.type);
    const states = Object.fromEntries(providers.map(provider => [provider, {
      page, offset: 0, exhausted: false, ...prior?.continuation?.[provider], known: false, failed: false,
    }]));
    const promise = (async () => {
      const end = now() + budget, groups = [], verified = new Set(), sources = [], failed = [], repairs = [];
      let closed = false, timer, repaint, emitted = false, finish;
      const completion = new Promise(resolve => { finish = resolve; });
      function items() {
        const current = groups.flatMap(group => group.item ? [group.item] : []);
        // A transient outage should not erase a verified shelf. New index evidence takes priority.
        const retained = (old?.items ?? []).filter(item => !groups.some(group => group.choices.some(value => sameEdition(item, value.series))));
        return [...current, ...retained].slice(0, size);
      }
      function result() {
        const visible = items();
        return { items: visible, total: visible.length, hasNext: Object.values(states).some(state => state.known && !state.failed && !state.exhausted) || !sources.length && Boolean(old?.hasNext),
          estimated: true, sources: [...sources], failedSources: [...failed], federated: true,
          continuation: !sources.length && old?.continuation || Object.fromEntries(Object.entries(states).map(([provider, state]) => [provider, { page: state.page, offset: state.offset, exhausted: state.exhausted }])),
          seenKeys: [...seenKeys, ...visible.flatMap(item => item.editionKeys ?? [item.key])].slice(-1500),
          seenEditions: [...seenEditions, ...visible.map(({ title, aliases, type, year }) => ({ title, aliases, type, year }))].slice(-500) };
      }
      function done() {
        if (closed) return;
        closed = true; clearTimeout(timer); clearTimeout(repaint);
        const value = result(); onUpdate?.(value); finish(value);
      }
      function update() {
        if (closed || !items().length) return;
        if (!emitted) { emitted = true; onUpdate?.(result()); }
        else if (!repaint) repaint = setTimeout(() => { repaint = null; if (!closed) onUpdate?.(result()); }, 40);
      }
      function accept(value) {
        if (!value?.chapters?.length || verified.has(value.series.key) || !['manga', 'manhwa', 'manhua'].includes(value.series.type) ||
          value.series.language !== 'en' || options.type && value.series.type !== options.type || seenEditions.some(item => sameEdition(item, value.series))) return;
        verified.add(value.series.key);
        const matches = groups.filter(group => group.choices.every(choice => sameEdition(choice.series, value.series)));
        const group = matches.length === 1 ? matches[0] : { choices: [], item: null };
        if (matches.length !== 1) groups.push(group);
        group.choices.push(value);
        const knownLast = Math.max(0, ...(old?.items ?? []).filter(item => sameEdition(item, value.series)).map(item => item.chapterCoverage?.lastAvailable || 0));
        group.item = groupItem(group.choices, options.genre, knownLast);
        if (!group.item && repairs.length < 2) repairs.push(value.series);
        update();
      }
      async function scan(provider) {
        const state = states[provider];
        for (let fetched = 0; fetched < maxPages && !closed && !state.exhausted && now() < end; fetched++) {
          let response;
          try { response = await reader.search(provider, { ...options, page: state.page, deadline: end }); }
          catch { state.failed = true; failed.push(provider); return; }
          if (closed) return;
          state.known = true; if (!sources.includes(provider)) sources.push(provider);
          const rows = response.items, start = state.offset;
          for (let at = start; at < rows.length && !closed && now() < end; at++) {
            let value;
            try { if (!seenKeys.has(rows[at].key)) value = await reader.available(rows[at], { deadline: end }); } catch { /* One title cannot stop the page. */ }
            if (closed) return;
            state.offset = at + 1;
            if (state.offset >= rows.length) {
              if (response.hasNext) { state.page++; state.offset = 0; } else state.exhausted = true;
            }
            accept(value);
            if (groups.filter(group => group.item).length >= size) { done(); return; }
          }
          if (!rows.length || start >= rows.length) {
            if (response.hasNext) { state.page++; state.offset = 0; } else state.exhausted = true;
          }
        }
      }
      timer = setTimeout(done, budget);
      (async () => {
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(concurrency, providers.length) }, async () => {
          while (!closed && next < providers.length) await scan(providers[next++]);
        }));
        // Repairs follow normal candidates; an incomplete title cannot hold up usable titles.
        for (const item of repairs) {
          if (closed || now() >= end || !reader.resolve) break;
          const resolved = await reader.resolve(item, { discover: true, deadline: end }).catch(() => null);
          if (!closed && resolved) resolved.choices.forEach(accept);
          if (groups.filter(group => group.item).length >= size) break;
        }
        done();
      })().catch(done);
      const value = await completion;
      const refreshed = value.items.every(item => groups.some(group => group.item === item));
      saved[key] = { result: value, until: refreshed ? now() + FRESH : saved[key]?.until ?? now(), keepUntil: now() + KEEP };
      saved = Object.fromEntries(Object.entries(saved).filter(([, entry]) => keepUntil(entry) > now()).slice(-12));
      try { const encoded = JSON.stringify(saved); if (encoded.length < 1000000) storage?.setItem(storageKey, encoded); } catch { /* Reading works without persistence. */ }
      return value;
    })();
    sessions.set(key, { until: now() + 20000, promise });
    if (sessions.size > 30) sessions.delete(sessions.keys().next().value);
    return promise;
  }
  return { search, cached };
}
